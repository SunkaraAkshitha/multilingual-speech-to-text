import numpy as np

from app.services.audio_pipeline import (
    RealTimeAudioSession,
    merge_with_overlap_dedup,
    resample_audio_linear,
)
from app.services.whisper_service import classify_mixed_language


def test_overlap_deduplication():
    merged = merge_with_overlap_dedup(
        "Hello मेरा नाम",
        "मेरा नाम Akshitha है and I am learning Python.",
    )
    assert merged == "Hello मेरा नाम Akshitha है and I am learning Python."


def test_mixed_language_classification():
    assert classify_mixed_language("Hello, मेरा नाम Akshitha है", "hi") == "hi+en (mixed)"
    assert classify_mixed_language("नमस्ते मेरा नाम अक्षिता है", "hi") == "hi"
    assert classify_mixed_language("Hello my name is Akshitha", "en") == "en"


def test_odd_byte_chunk_and_silence_trimming():
    session = RealTimeAudioSession(input_sample_rate=16000)

    # Send 3 seconds of silence in odd-aligned chunks to verify carryover and trimming
    silence_pcm = np.zeros(16000, dtype="<i2").tobytes()
    half_plus_one = len(silence_pcm) // 2 + 1
    session.append_pcm16_bytes(silence_pcm[:half_plus_one])
    session.append_pcm16_bytes(silence_pcm[half_plus_one:])
    session.append_pcm16_bytes(silence_pcm)
    session.append_pcm16_bytes(silence_pcm)

    # Buffer should be trimmed to pre-roll (< 1.0s) instead of growing indefinitely on silence
    assert session.active_duration < 1.0
    assert not session.has_speech_in_active


def test_resampling_48k_to_16k():
    # 0.5s at 48kHz -> 24000 samples -> 8000 samples at 16kHz
    tone_48k = np.sin(2 * np.pi * 440 * np.arange(24000) / 48000.0).astype(np.float32)
    resampled = resample_audio_linear(tone_48k, 48000, 16000)
    assert resampled.shape[0] == 8000
    assert resampled.dtype == np.float32
