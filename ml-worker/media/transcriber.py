"""Word-level timestamps via faster-whisper (tiny, CPU int8).

Runs on CPU so it never spends ZeroGPU quota. Under MOCK_INFERENCE, or when
faster-whisper is not installed, it returns [] and the pipeline still works
(metrics just lose transcript context).
"""
from __future__ import annotations

import functools

import config
from models.encoder_adapter import Word


@functools.lru_cache(maxsize=1)
def _model():
    from faster_whisper import WhisperModel  # lazy, heavy import

    return WhisperModel(config.WHISPER_MODEL, device="cpu", compute_type="int8")


def transcribe(audio_path: str | None) -> list[Word]:
    if not audio_path or config.MOCK_INFERENCE:
        return []
    try:
        model = _model()
    except ImportError:
        return []
    segments, _info = model.transcribe(audio_path, word_timestamps=True, vad_filter=True)
    words: list[Word] = []
    for seg in segments:
        for w in seg.words or []:
            text = w.word.strip()
            if text:
                words.append(Word(text, float(w.start), float(w.end)))
    return words
