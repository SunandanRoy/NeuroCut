"""NeuroCut ML worker — Gradio UI + API on Hugging Face Spaces (ZeroGPU).

API endpoints (called from the browser with @gradio/client):
  /analyze_single      (video)                             -> result JSON
  /analyze_tournament  (video_a, video_b, video_c, labels) -> result JSON
  /simulate_script     (script, voice)                     -> (result JSON, previs MP4)
  /engine_info         ()                                  -> engine status (no GPU)

ZeroGPU quota rules (quota is charged for the *declared* duration, and failed
runs still cost):
  * Exactly one @spaces.GPU function, `_gpu_infer`, with duration=30.
  * Weights load on CPU in a background thread at start-up - never inside the
    GPU window, never on page load.
  * All CPU work (ffmpeg, whisper transcription, frame/mel preprocessing,
    edge-tts) runs in `prepare_batch()` BEFORE the GPU is requested. If the
    model failed to load, we never ask for a GPU at all.
  * A whole tournament (2-3 cuts) is ONE GPU call.
  * Any failure (load error, quota exhausted, timeout) -> deterministic
    `heuristic` CPU engine, `engine.degraded = true`.
"""
from __future__ import annotations

try:  # must be imported before torch initialises CUDA
    import spaces

    GPU = spaces.GPU
except ImportError:  # local / CI: no-op decorator
    def GPU(*_args, **_kwargs):
        return lambda fn: fn

import logging
import threading

import gradio as gr

import config
import pipeline
from media.preprocessor import MediaError
from media.script_previs import ScriptError
from models.encoder_adapter import get_encoder

logging.basicConfig(level=logging.INFO)
log = logging.getLogger("neurocut")

ENCODER = get_encoder()


def _warm_up() -> None:
    load = getattr(ENCODER, "load", None)
    if load is None:
        return
    try:
        load()
        log.info("Neural engine %s ready", ENCODER.name)
    except Exception as exc:  # noqa: BLE001
        log.warning("Neural engine %s unavailable, using %s fallback: %s",
                    ENCODER.name, config.FALLBACK_ENCODER, exc)


@GPU(duration=config.GPU_DURATION_S)  # 30 s: quota is charged for the declared duration
def _gpu_infer(prepared: list):
    """The ONLY GPU function: network forward passes on pre-processed inputs."""
    import time

    import torch

    device = "cuda" if torch.cuda.is_available() else "cpu"
    t0 = time.perf_counter()
    out = ENCODER.infer_batch(prepared, device)
    log.info("gpu_infer: %d video(s) on %s in %.2fs (budget %ds)", len(prepared), device,
             time.perf_counter() - t0, config.GPU_DURATION_S)
    return out


def _encode(medias):
    # CPU first: raises (and falls back) before any GPU reservation if the
    # model is not loaded or the media can't be prepared.
    prepared = ENCODER.prepare_batch(medias)
    if not ENCODER.requires_gpu:
        return ENCODER.infer_batch(prepared, "cpu")
    return _gpu_infer(prepared)


def _run(fn, **kwargs):
    return pipeline.run_with_fallback(fn, ENCODER, encode_fn=_encode, **kwargs)


def _fail(exc: Exception):
    if isinstance(exc, (MediaError, ScriptError)):
        raise gr.Error(str(exc))
    log.exception("analysis failed")
    raise gr.Error("Analysis failed. Try a shorter or re-encoded clip.")


def analyze_single(video: str) -> dict:
    try:
        return _run(pipeline.analyze_paths, paths=[video], labels=None, mode="single")
    except Exception as exc:  # noqa: BLE001
        _fail(exc)


def analyze_tournament(video_a: str, video_b: str, video_c: str | None = None, labels: str = "") -> dict:
    try:
        names = [s.strip() for s in (labels or "").split(",")] if labels else None
        paths = [p for p in (video_a, video_b, video_c) if p]
        if len(paths) < 2:
            raise MediaError("A tournament needs at least two cuts.")
        return _run(pipeline.analyze_paths, paths=paths, labels=names, mode="tournament")
    except Exception as exc:  # noqa: BLE001
        _fail(exc)


def simulate_script(script: str, voice: str = config.DEFAULT_TTS_VOICE):
    try:
        return _run(pipeline.analyze_script, script=script, voice=voice)
    except Exception as exc:  # noqa: BLE001
        _fail(exc)


def engine_info() -> dict:
    """Cheap status endpoint the web app can poll (no inference)."""
    return {**ENCODER.describe(), "fallback": config.FALLBACK_ENCODER, "gpu_duration_s": config.GPU_DURATION_S,
            "max_duration_s": config.MAX_DURATION_S, "max_script_words": config.MAX_SCRIPT_WORDS}


VOICES = ["en-US-AriaNeural", "en-US-GuyNeural", "en-GB-SoniaNeural", "en-IN-NeerjaNeural", "en-AU-NatashaNeural"]
VIDEO_TYPES = [".mp4", ".mov", ".webm", ".mkv", ".m4v"]

with gr.Blocks(title="NeuroCut ML Worker") as demo:
    gr.Markdown(
        "# NeuroCut ML worker\n"
        f"Engine: **{ENCODER.name}** (ZeroGPU, falls back to {config.FALLBACK_ENCODER}) · max {int(config.MAX_DURATION_S)} s per clip. "
        "This Space is the inference backend; use the NeuroCut web app for the full experience."
    )
    with gr.Tab("Single video"):
        v = gr.File(label="Video", file_types=VIDEO_TYPES, type="filepath")
        out1 = gr.JSON(label="Result")
        gr.Button("Analyze", variant="primary").click(analyze_single, v, out1, api_name="analyze_single")
    with gr.Tab("A/B tournament"):
        with gr.Row():
            va = gr.File(label="Cut A", file_types=VIDEO_TYPES, type="filepath")
            vb = gr.File(label="Cut B", file_types=VIDEO_TYPES, type="filepath")
            vc = gr.File(label="Cut C (optional)", file_types=VIDEO_TYPES, type="filepath")
        lbl = gr.Textbox(label="Labels (comma separated, optional)", placeholder="Fast hook, Slow hook")
        out2 = gr.JSON(label="Result")
        gr.Button("Run tournament", variant="primary").click(
            analyze_tournament, [va, vb, vc, lbl], out2, api_name="analyze_tournament")
    with gr.Tab("Script simulator"):
        sc = gr.Textbox(label=f"Script (max {config.MAX_SCRIPT_WORDS} words)", lines=8)
        vo = gr.Dropdown(VOICES, value=config.DEFAULT_TTS_VOICE, label="Voice")
        out3 = gr.JSON(label="Result")
        out3v = gr.Video(label="Scratch storyboard")
        gr.Button("Simulate", variant="primary").click(
            simulate_script, [sc, vo], [out3, out3v], api_name="simulate_script")
    info_btn = gr.Button("Engine info", visible=False)
    info_out = gr.JSON(visible=False)
    info_btn.click(engine_info, None, info_out, api_name="engine_info")

demo.queue(default_concurrency_limit=1, max_size=16)
threading.Thread(target=_warm_up, name="engine-warm-up", daemon=True).start()

if __name__ == "__main__":
    demo.launch()
