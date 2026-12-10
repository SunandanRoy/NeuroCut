"""Word-level timestamps via faster-whisper (tiny, CPU int8).

Runs on CPU, before any GPU is requested. The transcript only enriches Fixer
context, so it is best-effort: under MOCK_INFERENCE, when faster-whisper is
missing, or when transcription fails for any reason, it returns [] and the
analysis continues.

We pass the already-decoded 16 kHz mono waveform (not a file path) so
faster-whisper never calls PyAV, whose open() signature changes across
versions (`metadata_errors` was removed in newer PyAV).
"""
from __future__ import annotations

import functools
import logging

import config
from models.encoder_adapter import Word

log = logging.getLogger("neurocut")


@functools.lru_cache(maxsize=1)
def _model():
    from faster_whisper import WhisperModel  # lazy, heavy import

    return WhisperModel(config.WHISPER_MODEL, device="cpu", compute_type="int8")


def transcribe(audio_path: str | None) -> list[Word]:
    if not audio_path or config.MOCK_INFERENCE:
        return []
    try:
        from media.features import read_wav_mono

        audio, sr = read_wav_mono(audio_path)
        if sr != config.AUDIO_SR or audio.size == 0:
            return []
        segments, _info = _model().transcribe(audio, word_timestamps=True, vad_filter=True)
        words: list[Word] = []
        for seg in segments:
            for w in seg.words or []:
                text = w.word.strip()
                if text:
                    words.append(Word(text, float(w.start), float(w.end)))
        return words
    except Exception as exc:  # noqa: BLE001 - transcript is optional
        log.warning("transcription skipped: %s", exc)
        return []
