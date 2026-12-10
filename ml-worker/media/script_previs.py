"""Stage 1: script -> scratch voiceover + timed keyword storyboard MP4.

edge-tts gives the voice *and* exact word timings, so no transcription pass is
needed. Frames are drawn with Pillow and stitched with ffmpeg's concat demuxer
(lighter and more stable than moviepy, whose 2.x API broke 1.x code).

Offline / MOCK fallback: timings are estimated (~2.5 words/s plus punctuation
pauses) and the voice is replaced by a speech-shaped noise envelope, so the
whole stage still runs at $0 with no network.
"""
from __future__ import annotations

import asyncio
import os
import re
import subprocess
import tempfile
import wave
from dataclasses import dataclass

import numpy as np
from PIL import Image, ImageDraw, ImageFont

import config
from models.atlas_mapper import transcript_lines
from models.encoder_adapter import Word

W, H = 854, 480
STOPWORDS = set("""a an the and or but if then so of to in on at by for with from as is are was were be been
it its this that these those you your we our they their i me my he she his her them us do does did not no
just very really can will would should could have has had about into over than too also""".split())


class ScriptError(ValueError):
    pass


@dataclass
class PrevisResult:
    video_path: str
    audio_path: str
    words: list[Word]
    duration_s: float
    tts_engine: str


def clean_script(script: str) -> str:
    text = re.sub(r"\s+", " ", (script or "")).strip()
    if not text:
        raise ScriptError("Script is empty.")
    n = len(text.split())
    if n > config.MAX_SCRIPT_WORDS:
        raise ScriptError(f"Script has {n} words; the limit is {config.MAX_SCRIPT_WORDS}.")
    return text


# ------------------------------------------------------------------ timings
def estimate_word_timings(text: str, wps: float = 2.5) -> list[Word]:
    t, words = 0.3, []
    for tok in text.split():
        dur = max(0.18, (0.6 + 0.08 * len(tok)) / wps)
        words.append(Word(tok, round(t, 3), round(t + dur, 3)))
        t += dur + (0.45 if tok[-1:] in ".!?" else 0.2 if tok[-1:] in ",;:" else 0.04)
    return words


def synth_placeholder_audio(words: list[Word], path: str, duration: float, sr: int = config.AUDIO_SR) -> None:
    rng = np.random.default_rng(len(words))
    n = int(duration * sr)
    env = np.zeros(n)
    for w in words:
        s, e = int(w.start * sr), min(n, int(w.end * sr))
        if e > s:
            env[s:e] = np.hanning(e - s) * (0.25 + 0.02 * len(w.text))
    sig = rng.standard_normal(n) * env
    sig = np.convolve(sig, np.ones(8) / 8, mode="same")
    pcm = (np.clip(sig, -1, 1) * 32767).astype(np.int16)
    with wave.open(path, "wb") as f:
        f.setnchannels(1)
        f.setsampwidth(2)
        f.setframerate(sr)
        f.writeframes(pcm.tobytes())


async def _edge_tts(text: str, voice: str, mp3_path: str) -> list[Word]:
    import edge_tts  # lazy

    try:
        comm = edge_tts.Communicate(text, voice, boundary="WordBoundary")
    except TypeError:  # older edge-tts without the boundary kwarg
        comm = edge_tts.Communicate(text, voice)
    words: list[Word] = []
    with open(mp3_path, "wb") as f:
        async for chunk in comm.stream():
            if chunk["type"] == "audio":
                f.write(chunk["data"])
            elif chunk["type"] == "WordBoundary":
                start = chunk["offset"] / 1e7
                words.append(Word(chunk["text"], start, start + chunk["duration"] / 1e7))
    return words


def synthesize_voice(text: str, voice: str, out_dir: str) -> tuple[str, list[Word], str]:
    wav = os.path.join(out_dir, "voice.wav")
    if not config.MOCK_INFERENCE:
        try:
            mp3 = os.path.join(out_dir, "voice.mp3")
            words = asyncio.run(_edge_tts(text, voice, mp3))
            if words:
                subprocess.run(["ffmpeg", "-y", "-v", "error", "-i", mp3, "-ac", "1",
                                "-ar", str(config.AUDIO_SR), wav], check=True, capture_output=True)
                return wav, words, f"edge-tts:{voice}"
        except Exception:  # network / service hiccup -> offline fallback
            pass
    words = estimate_word_timings(text)
    synth_placeholder_audio(words, wav, words[-1].end + 0.6)
    return wav, words, "offline-estimate"


# ------------------------------------------------------------------- frames
def _font(size: int):
    for name in ("DejaVuSans-Bold.ttf", "Arial Bold.ttf", "LiberationSans-Bold.ttf"):
        try:
            return ImageFont.truetype(name, size)
        except OSError:
            continue
    return ImageFont.load_default(size=size)


def keyword(text: str) -> str:
    toks = [re.sub(r"[^\w'-]", "", t) for t in text.split()]
    toks = [t for t in toks if t and t.lower() not in STOPWORDS]
    return max(toks, key=len).upper() if toks else text.split()[0].upper()


def render_card(text: str, idx: int, total: int, path: str) -> None:
    hue = (idx * 47) % 360
    bg = Image.new("RGB", (W, H), _hsl(hue, 0.35, 0.14))
    d = ImageDraw.Draw(bg)
    kw = keyword(text)
    big = _font(64 if len(kw) < 12 else 44)
    small = _font(26)
    bw = d.textlength(kw, font=big)
    d.text(((W - bw) / 2, H * 0.32), kw, font=big, fill=(245, 245, 250))
    # Wrap the phrase underneath.
    lines, cur = [], ""
    for tok in text.split():
        if d.textlength(f"{cur} {tok}".strip(), font=small) > W * 0.8:
            lines.append(cur)
            cur = tok
        else:
            cur = f"{cur} {tok}".strip()
    lines.append(cur)
    for k, ln in enumerate(lines[:3]):
        lw = d.textlength(ln, font=small)
        d.text(((W - lw) / 2, H * 0.58 + k * 34), ln, font=small, fill=(190, 195, 210))
    d.text((24, H - 40), f"STORYBOARD {idx + 1}/{total}", font=_font(18), fill=(120, 125, 140))
    bg.save(path)


def _hsl(h: float, s: float, l: float) -> tuple[int, int, int]:
    import colorsys

    r, g, b = colorsys.hls_to_rgb(h / 360, l, s)
    return int(r * 255), int(g * 255), int(b * 255)


def build_previs(script: str, voice: str | None = None, out_dir: str | None = None) -> PrevisResult:
    text = clean_script(script)
    out_dir = out_dir or tempfile.mkdtemp(prefix="neurocut_previs_")
    wav, words, engine = synthesize_voice(text, voice or config.DEFAULT_TTS_VOICE, out_dir)
    duration = min(words[-1].end + 0.6, config.MAX_DURATION_S)
    phrases = transcript_lines(words, max_words=6, gap_s=0.5)
    concat = os.path.join(out_dir, "frames.txt")
    with open(concat, "w") as f:
        for i, ph in enumerate(phrases):
            img = os.path.join(out_dir, f"card_{i:03d}.png")
            render_card(ph["text"], i, len(phrases), img)
            start = 0.0 if i == 0 else ph["start"]
            end = phrases[i + 1]["start"] if i + 1 < len(phrases) else duration
            f.write(f"file '{img}'\nduration {max(0.1, end - start):.3f}\n")
        f.write(f"file '{img}'\n")  # concat demuxer needs the last frame repeated
    video = os.path.join(out_dir, "previs.mp4")
    subprocess.run(["ffmpeg", "-y", "-v", "error", "-f", "concat", "-safe", "0", "-i", concat, "-i", wav,
                    "-vf", f"fps={config.TARGET_FPS},format=yuv420p", "-c:v", "libx264", "-preset", "veryfast",
                    "-c:a", "aac", "-t", f"{duration:.3f}", video], check=True, capture_output=True)
    return PrevisResult(video, wav, words, duration, engine)
