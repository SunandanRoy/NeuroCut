"""Central runtime configuration. Every knob is an env var so the HF Space,
CI, and local runs share one code path."""
from __future__ import annotations

import os


def env_bool(name: str, default: bool = False) -> bool:
    val = os.getenv(name)
    if val is None:
        return default
    return val.strip().lower() in {"1", "true", "yes", "on"}


# Forces the synthetic MockEncoder everywhere (pytest, CI, sandbox).
MOCK_INFERENCE = env_bool("MOCK_INFERENCE", False)

# tiny-tribe (default, CPU neural) | heuristic (CPU features) | mock | tribe-v2 | mirage
ENCODER_NAME = "mock" if MOCK_INFERENCE else os.getenv("NEUROCUT_ENCODER", "tiny-tribe")
FALLBACK_ENCODER = "heuristic"

# Media limits (PRD §4): compress on CPU before anything touches the GPU.
MAX_DURATION_S = float(os.getenv("NEUROCUT_MAX_DURATION_S", "90"))
TARGET_HEIGHT = 480
TARGET_FPS = 15
AUDIO_SR = 16_000
MAX_SCRIPT_WORDS = 250
MAX_TOURNAMENT_VARIANTS = 3

# ZeroGPU: quota is deducted for the DECLARED duration (failed runs included),
# so keep this tight. Standard "large" GPU only, never xlarge (2x quota).
GPU_DURATION_S = int(os.getenv("NEUROCUT_GPU_DURATION_S", "30"))

# Model windowing (PRD §3): <=20 s segments, 2.0 s output grid.
SEGMENT_S = 20.0
OUTPUT_TR = 2.0

# Whisper model for word timestamps.
WHISPER_MODEL = os.getenv("NEUROCUT_WHISPER_MODEL", "tiny")

DEFAULT_TTS_VOICE = os.getenv("NEUROCUT_TTS_VOICE", "en-US-AriaNeural")
