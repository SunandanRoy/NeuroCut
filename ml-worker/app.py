"""NeuroCut ML worker — Gradio UI + API on Hugging Face Spaces (ZeroGPU).

API endpoints (called from the browser with @gradio/client):
  /analyze_single      (video)                       -> result JSON
  /analyze_tournament  (video_a, video_b, video_c, labels) -> result JSON
  /simulate_script     (script, voice)               -> (result JSON, previs MP4)

Quota rules (PRD §4):
  * Nothing touches the GPU on page load.
  * CPU work (ffmpeg, whisper, previs) happens *outside* the GPU window.
  * A tournament is ONE @spaces.GPU call.
  * If the daily ZeroGPU quota is exhausted, we transparently fall back to the
    CPU heuristic engine and mark the result `engine.degraded = true`.
"""
from __future__ import annotations

import json
import logging

import gradio as gr

import config
import pipeline
from media.preprocessor import MediaError
from media.script_previs import ScriptError
from models.encoder_adapter import MediaInput, get_encoder

log = logging.getLogger("neurocut")

try:  # Only present on HF Spaces.
    import spaces

    gpu = spaces.GPU
except ImportError:  # local / CI
    def gpu(*_args, **_kwargs):
        return lambda fn: fn

ENCODER = get_encoder()


@gpu(duration=config.GPU_DURATION_S)  # standard "large" GPU, never xlarge
def _gpu_encode_batch(medias: list[MediaInput]):
    return ENCODER.encode_batch(medias)


def _is_quota_error(exc: Exception) -> bool:
    msg = str(exc).lower()
    return "quota" in msg or "zerogpu" in msg or "gpu task aborted" in msg


def _run(fn, **kwargs):
    """Run a pipeline function on the configured engine, falling back to CPU."""
    if not ENCODER.requires_gpu:
        return fn(encoder=ENCODER, **kwargs)
    try:
        return fn(encoder=ENCODER, encode_fn=_gpu_encode_batch, **kwargs)
    except Exception as exc:  # noqa: BLE001
        if not _is_quota_error(exc):
            raise
        log.warning("GPU quota exhausted, falling back to heuristic engine: %s", exc)
        result = fn(encoder=get_encoder("heuristic"), **kwargs)
        payload = result[0] if isinstance(result, tuple) else result
        payload["engine"]["degraded"] = True
        payload["engine"]["note"] = "Daily GPU quota reached - scored with the CPU heuristic engine."
        return result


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
    """Cheap CPU-only endpoint the web app can poll; never touches the GPU."""
    return {**ENCODER.describe(), "max_duration_s": config.MAX_DURATION_S,
            "max_script_words": config.MAX_SCRIPT_WORDS}


VOICES = ["en-US-AriaNeural", "en-US-GuyNeural", "en-GB-SoniaNeural", "en-IN-NeerjaNeural", "en-AU-NatashaNeural"]
VIDEO_TYPES = [".mp4", ".mov", ".webm", ".mkv", ".m4v"]

with gr.Blocks(title="NeuroCut ML Worker") as demo:
    gr.Markdown(
        "# NeuroCut ML worker\n"
        f"Engine: **{ENCODER.name}** · max {int(config.MAX_DURATION_S)} s per clip. "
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

if __name__ == "__main__":
    demo.launch()
