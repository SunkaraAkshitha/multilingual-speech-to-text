import logging
import threading
import time
from typing import Dict, List, Optional

import numpy as np

from app.config import get_settings
from app.services.whisper_service import WhisperResult, whisper_service

logger = logging.getLogger(__name__)


def merge_with_overlap_dedup(existing_text: str, new_text: str, max_overlap_words: int = 6) -> str:
    """
    Append new_text to existing_text while removing duplicated overlapping boundary words
    that can appear when splitting long continuous speech across audio windows.
    """
    existing_clean = existing_text.strip()
    new_clean = new_text.strip()
    if not existing_clean:
        return new_clean
    if not new_clean:
        return existing_clean

    existing_words = existing_clean.split()
    new_words = new_clean.split()

    max_k = min(max_overlap_words, len(existing_words), len(new_words))
    overlap = 0
    for k in range(max_k, 0, -1):
        tail = [w.lower().strip(".,!?।") for w in existing_words[-k:]]
        head = [w.lower().strip(".,!?।") for w in new_words[:k]]
        if tail == head:
            overlap = k
            break

    merged_words = existing_words + new_words[overlap:]
    return " ".join(merged_words).strip()


def resample_audio_linear(samples: np.ndarray, src_rate: int, dst_rate: int) -> np.ndarray:
    """Resample 1D float32 audio cleanly when client sample rate differs from 16kHz."""
    if src_rate == dst_rate or samples.size == 0:
        return samples
    duration = samples.size / float(src_rate)
    target_len = max(1, int(round(duration * dst_rate)))
    src_indices = np.linspace(0, samples.size - 1, num=samples.size, dtype=np.float64)
    dst_indices = np.linspace(0, samples.size - 1, num=target_len, dtype=np.float64)
    return np.interp(dst_indices, src_indices, samples).astype(np.float32)


class RealTimeAudioSession:
    """
    Thread-safe buffered PCM audio session for a single WebSocket connection.

    Separates finalized ('committed') utterances from the active ('partial') utterance window,
    handles odd-byte frames, silence trimming, noise rejection, and slice-safe utterance commits
    so audio arriving during Whisper inference is never dropped.
    """

    def __init__(self, input_sample_rate: int = 16000, language: Optional[str] = None) -> None:
        self.settings = get_settings()
        self.target_rate = self.settings.AUDIO_SAMPLE_RATE
        self.input_sample_rate = max(8000, min(96000, int(input_sample_rate or 16000)))
        self.language = None if language in (None, "", "auto") else language

        self._lock = threading.Lock()
        self._leftover_byte = b""
        self.active_audio = np.empty(0, dtype=np.float32)
        self.has_speech_in_active = False
        self.silence_duration = 0.0
        self.total_audio_duration = 0.0
        self._last_partial_infer_ts = 0.0

        self.committed_text = ""
        self.partial_text = ""
        self.detected_languages: List[str] = []
        self.last_detected_language = "unknown"

    def set_config(self, sample_rate: Optional[int] = None, language: Optional[str] = None) -> None:
        with self._lock:
            if sample_rate is not None:
                self.input_sample_rate = max(8000, min(96000, int(sample_rate)))
            if language is not None:
                self.language = None if language in ("", "auto") else language

    def append_pcm16_bytes(self, raw_bytes: bytes) -> Dict[str, float]:
        """
        Decode incoming little-endian int16 PCM bytes, handle odd-byte alignment,
        resample to 16kHz float32, and update silence/speech tracking.
        """
        if not raw_bytes:
            return {"chunk_duration": 0.0, "rms": 0.0}

        with self._lock:
            combined = self._leftover_byte + raw_bytes
            if len(combined) % 2 != 0:
                self._leftover_byte = combined[-1:]
                combined = combined[:-1]
            else:
                self._leftover_byte = b""

            if not combined:
                return {"chunk_duration": 0.0, "rms": 0.0}

            pcm_int16 = np.frombuffer(combined, dtype="<i2")
            samples = pcm_int16.astype(np.float32) / 32768.0

            if self.input_sample_rate != self.target_rate:
                samples = resample_audio_linear(samples, self.input_sample_rate, self.target_rate)

            chunk_duration = samples.size / float(self.target_rate)
            self.total_audio_duration += chunk_duration

            rms = float(np.sqrt(np.mean(np.square(samples)))) if samples.size > 0 else 0.0
            self.active_audio = np.concatenate([self.active_audio, samples])

            if rms < self.settings.RMS_SILENCE_THRESHOLD:
                self.silence_duration += chunk_duration
            else:
                self.silence_duration = 0.0
                self.has_speech_in_active = True

            # Keep only a 0.35s pre-roll if buffer only contains silence/background noise
            if not self.has_speech_in_active and self.active_audio.size > int(2.0 * self.target_rate):
                keep_samples = int(0.35 * self.target_rate)
                self.active_audio = self.active_audio[-keep_samples:]

            return {"chunk_duration": chunk_duration, "rms": rms}

    @property
    def active_duration(self) -> float:
        with self._lock:
            return self.active_audio.size / float(self.target_rate)

    def should_commit_utterance(self) -> bool:
        with self._lock:
            if not self.has_speech_in_active:
                return False
            dur = self.active_audio.size / float(self.target_rate)
            if self.silence_duration >= self.settings.SILENCE_COMMIT_SEC and dur >= 0.5:
                return True
            if dur >= self.settings.MAX_ACTIVE_BUFFER_SEC:
                return True
            return False

    def should_transcribe_partial(self) -> bool:
        with self._lock:
            if not self.has_speech_in_active:
                return False
            dur = self.active_audio.size / float(self.target_rate)
            if dur < self.settings.MIN_AUDIO_WINDOW_SEC:
                return False
            now = time.monotonic()
            return (now - self._last_partial_infer_ts) >= self.settings.PARTIAL_TRANSCRIBE_INTERVAL_SEC

    def _record_language(self, result: WhisperResult) -> None:
        if result.text and result.detected_language and result.detected_language != "unknown":
            self.detected_languages.append(result.detected_language)
            unique = set(self.detected_languages)
            if "hi+en (mixed)" in unique or ("hi" in unique and "en" in unique):
                self.last_detected_language = "hi+en (mixed)"
            else:
                self.last_detected_language = result.detected_language

    def process_partial_sync(self) -> Optional[dict]:
        """Run non-final Whisper pass on active utterance window (called in worker thread)."""
        with self._lock:
            audio_copy = self.active_audio.copy()
            lang = self.language
            self._last_partial_infer_ts = time.monotonic()

        result = whisper_service.transcribe_audio(
            audio_copy,
            language=lang,
            is_final=False,
        )

        with self._lock:
            self._record_language(result)
            self.partial_text = result.text
            return self._build_payload_locked(event_type="partial")

    def commit_active_sync(self, keep_overlap_tail: bool = False) -> dict:
        """
        Run final Whisper pass on snapshot of active_audio, commit text,
        and slice out only the processed samples so new audio arriving during inference is kept.
        """
        with self._lock:
            audio_copy = self.active_audio.copy()
            snap_len = audio_copy.size
            lang = self.language
            forced_split = keep_overlap_tail and (snap_len / float(self.target_rate)) >= self.settings.MAX_ACTIVE_BUFFER_SEC
            overlap_samples = int(0.25 * self.target_rate) if forced_split else 0
            consume_upto = max(0, snap_len - overlap_samples)

            self.active_audio = self.active_audio[consume_upto:]
            remaining_rms = (
                float(np.sqrt(np.mean(np.square(self.active_audio))))
                if self.active_audio.size > 0
                else 0.0
            )
            self.has_speech_in_active = remaining_rms >= self.settings.RMS_SILENCE_THRESHOLD
            self.silence_duration = 0.0
            self.partial_text = ""

        if snap_len >= int(0.25 * self.target_rate):
            result = whisper_service.transcribe_audio(
                audio_copy,
                language=lang,
                is_final=True,
            )
            with self._lock:
                if result.text:
                    self._record_language(result)
                    self.committed_text = merge_with_overlap_dedup(self.committed_text, result.text)
                return self._build_payload_locked(event_type="committed")

        with self._lock:
            return self._build_payload_locked(event_type="committed")

    def finalize_session_sync(self) -> dict:
        """Flush any remaining speech when recording stops."""
        with self._lock:
            has_remaining = self.has_speech_in_active and self.active_audio.size >= int(0.25 * self.target_rate)

        if has_remaining:
            self.commit_active_sync(keep_overlap_tail=False)

        with self._lock:
            self.active_audio = np.empty(0, dtype=np.float32)
            self.has_speech_in_active = False
            self.partial_text = ""
            return self._build_payload_locked(event_type="final")

    def _build_payload_locked(self, event_type: str) -> dict:
        full_text = (
            merge_with_overlap_dedup(self.committed_text, self.partial_text)
            if self.partial_text
            else self.committed_text
        )
        return {
            "type": event_type,
            "committed_text": self.committed_text,
            "partial_text": self.partial_text,
            "full_text": full_text,
            "detected_language": self.last_detected_language,
            "duration": round(self.total_audio_duration, 2),
        }

    def build_payload(self, event_type: str) -> dict:
        with self._lock:
            return self._build_payload_locked(event_type)
