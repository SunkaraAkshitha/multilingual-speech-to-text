import logging
import re
import threading
from dataclasses import dataclass
from typing import List, Optional

import numpy as np
from faster_whisper import WhisperModel

from app.config import get_settings

logger = logging.getLogger(__name__)

DEVANAGARI_RE = re.compile(r"[\u0900-\u097F]")
LATIN_WORD_RE = re.compile(r"[A-Za-z]{2,}")

# Common Whisper hallucinations on low-energy noise or short silence clips
HALLUCINATION_PHRASES = {
    "thank you.",
    "thank you",
    "thanks for watching.",
    "thanks for watching",
    "thank you for watching.",
    "subscribe",
    "you",
    "bye.",
    "bye",
    "mbc",
    "...",
}

MULTILINGUAL_INITIAL_PROMPT = (
    "नमस्ते, hello, यह Hindi और English की mixed conversation है."
)


@dataclass
class WhisperResult:
    text: str
    detected_language: str
    language_probability: float
    segments: List[dict]


def classify_mixed_language(text: str, raw_lang: str) -> str:
    """Detect whether the recognized text mixes Devanagari Hindi and English scripts."""
    has_devanagari = bool(DEVANAGARI_RE.search(text))
    has_latin = bool(LATIN_WORD_RE.search(text))

    if has_devanagari and has_latin:
        return "hi+en (mixed)"
    if has_devanagari:
        return "hi"
    if raw_lang:
        return raw_lang
    return "unknown"


class WhisperService:
    """Thread-safe lazy singleton wrapper around Faster-Whisper."""

    def __init__(self) -> None:
        self._model: Optional[WhisperModel] = None
        self._load_lock = threading.Lock()
        self._infer_lock = threading.Lock()
        self._settings = get_settings()

    @property
    def is_loaded(self) -> bool:
        return self._model is not None

    def get_model(self) -> WhisperModel:
        if self._model is None:
            with self._load_lock:
                if self._model is None:
                    logger.info(
                        "Loading Faster-Whisper model size='%s' device='%s' compute_type='%s'...",
                        self._settings.WHISPER_MODEL_SIZE,
                        self._settings.WHISPER_DEVICE,
                        self._settings.WHISPER_COMPUTE_TYPE,
                    )
                    self._model = WhisperModel(
                        self._settings.WHISPER_MODEL_SIZE,
                        device=self._settings.WHISPER_DEVICE,
                        compute_type=self._settings.WHISPER_COMPUTE_TYPE,
                        cpu_threads=self._settings.WHISPER_CPU_THREADS,
                    )
                    logger.info("Faster-Whisper model loaded successfully.")
        return self._model

    def preload(self) -> bool:
        """Eagerly load the Whisper model during startup or warmup."""
        try:
            self.get_model()
            return True
        except Exception as exc:
            logger.exception("Failed to preload Faster-Whisper model: %s", exc)
            return False

    def transcribe_audio(
        self,
        audio_float32: np.ndarray,
        language: Optional[str] = None,
        is_final: bool = False,
    ) -> WhisperResult:
        """
        Transcribe a 16kHz mono float32 numpy array using Faster-Whisper.
        Thread-safe and filters silence/noise hallucinations.
        """
        if audio_float32.size == 0:
            return WhisperResult(text="", detected_language="unknown", language_probability=0.0, segments=[])

        rms = float(np.sqrt(np.mean(np.square(audio_float32))))
        if rms < self._settings.RMS_SILENCE_THRESHOLD * 0.65:
            return WhisperResult(text="", detected_language="unknown", language_probability=0.0, segments=[])

        model = self.get_model()

        effective_language = language if language not in (None, "", "auto") else self._settings.default_language
        prompt = MULTILINGUAL_INITIAL_PROMPT if effective_language is None else None

        with self._infer_lock:
            segments_gen, info = model.transcribe(
                audio_float32,
                language=effective_language,
                task="transcribe",
                beam_size=2 if is_final else 1,
                best_of=1,
                vad_filter=self._settings.WHISPER_VAD_FILTER,
                vad_parameters={"min_silence_duration_ms": 350, "speech_pad_ms": 200},
                initial_prompt=prompt,
                condition_on_previous_text=False,
                no_speech_threshold=0.65,
                log_prob_threshold=-1.0,
                compression_ratio_threshold=2.4,
            )

            collected_texts: List[str] = []
            collected_segments: List[dict] = []

            for seg in segments_gen:
                seg_text = (seg.text or "").strip()
                if not seg_text:
                    continue
                # Guard against prompt leakage or low-confidence silence hallucinations
                if seg_text == MULTILINGUAL_INITIAL_PROMPT:
                    continue
                if seg.no_speech_prob > 0.78:
                    continue
                if seg_text.lower() in HALLUCINATION_PHRASES and rms < self._settings.RMS_SILENCE_THRESHOLD * 2.0:
                    continue

                collected_texts.append(seg_text)
                collected_segments.append(
                    {
                        "start": round(float(seg.start), 2),
                        "end": round(float(seg.end), 2),
                        "text": seg_text,
                    }
                )

        joined_text = " ".join(collected_texts).strip()
        # Strip accidental partial prompt echo if any
        if joined_text.startswith(MULTILINGUAL_INITIAL_PROMPT):
            joined_text = joined_text[len(MULTILINGUAL_INITIAL_PROMPT):].strip()

        raw_lang = getattr(info, "language", "unknown") or "unknown"
        lang_prob = float(getattr(info, "language_probability", 0.0) or 0.0)
        classified_lang = classify_mixed_language(joined_text, raw_lang)

        return WhisperResult(
            text=joined_text,
            detected_language=classified_lang,
            language_probability=round(lang_prob, 3),
            segments=collected_segments,
        )


whisper_service = WhisperService()
