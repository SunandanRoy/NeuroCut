"""CPU media compression (PRD §4): 480p, 15 fps, 16 kHz mono, <= 90 s.

Runs on the Space's free CPU *before* any GPU call so the GPU window is spent
only on inference.
"""
from __future__ import annotations

import hashlib
import json
import os
import subprocess
import tempfile
from dataclasses import dataclass

import config


class MediaError(ValueError):
    """User-facing media problem (bad file, too long, no streams)."""


@dataclass
class PreparedMedia:
    video_path: str | None
    audio_path: str | None
    duration_s: float
    original_duration_s: float
    truncated: bool
    content_hash: str


def file_sha256(path: str) -> str:
    h = hashlib.sha256()
    with open(path, "rb") as f:
        for chunk in iter(lambda: f.read(1 << 20), b""):
            h.update(chunk)
    return h.hexdigest()


def probe(path: str) -> dict:
    cmd = ["ffprobe", "-v", "error", "-show_entries", "format=duration:stream=codec_type",
           "-of", "json", path]
    try:
        info = json.loads(subprocess.run(cmd, check=True, capture_output=True, text=True).stdout)
    except (subprocess.CalledProcessError, json.JSONDecodeError) as exc:
        raise MediaError("Could not read this file. Upload an MP4/MOV/WebM video.") from exc
    kinds = {s.get("codec_type") for s in info.get("streams", [])}
    duration = float(info.get("format", {}).get("duration") or 0.0)
    if duration <= 0:
        raise MediaError("Video has no measurable duration.")
    return {"duration": duration, "has_video": "video" in kinds, "has_audio": "audio" in kinds}


def preprocess(path: str, out_dir: str | None = None) -> PreparedMedia:
    info = probe(path)
    if not info["has_video"] and not info["has_audio"]:
        raise MediaError("File contains neither video nor audio.")
    out_dir = out_dir or tempfile.mkdtemp(prefix="neurocut_")
    dur = min(info["duration"], config.MAX_DURATION_S)
    video_out = audio_out = None
    if info["has_video"]:
        video_out = os.path.join(out_dir, "video_480p.mp4")
        cmd = ["ffmpeg", "-y", "-v", "error", "-i", path, "-t", f"{dur:.3f}",
               "-vf", f"scale=-2:{config.TARGET_HEIGHT},fps={config.TARGET_FPS}",
               "-c:v", "libx264", "-preset", "veryfast", "-crf", "28", "-pix_fmt", "yuv420p"]
        cmd += (["-c:a", "aac", "-ac", "1", "-ar", str(config.AUDIO_SR)] if info["has_audio"] else ["-an"])
        subprocess.run(cmd + [video_out], check=True, capture_output=True)
    if info["has_audio"]:
        audio_out = os.path.join(out_dir, "audio_16k.wav")
        subprocess.run(["ffmpeg", "-y", "-v", "error", "-i", path, "-t", f"{dur:.3f}", "-vn",
                        "-ac", "1", "-ar", str(config.AUDIO_SR), "-c:a", "pcm_s16le", audio_out],
                       check=True, capture_output=True)
    return PreparedMedia(video_out, audio_out, dur, info["duration"],
                         info["duration"] > config.MAX_DURATION_S, file_sha256(path))
