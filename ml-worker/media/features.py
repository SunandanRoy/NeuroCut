"""Stimulus features for the CPU HeuristicEncoder.

All features are measured from the actual media, z-scored, and mixed into
pseudo Yeo-7 network signals using fixed, documented weights. This is a
transparent proxy, not a brain model: it encodes well-known editing heuristics
(novelty re-captures attention, habituation erodes it, dense speech over busy
visuals raises load, silence/mismatch weakens audio-visual coupling).
"""
from __future__ import annotations

import subprocess
import wave
from dataclasses import dataclass

import numpy as np

from models.encoder_adapter import YEO7, MediaInput

FRAME_W, FRAME_H = 96, 54


@dataclass
class Features:
    t: np.ndarray            # (N,) seconds
    motion: np.ndarray       # mean abs frame difference
    cuts: np.ndarray         # 1.0 at detected hard cuts
    complexity: np.ndarray   # edge density (visual clutter)
    loudness: np.ndarray     # log RMS
    onset: np.ndarray        # positive spectral-energy flux
    speech_rate: np.ndarray  # words / second (smoothed)
    speech_on: np.ndarray    # 1 while someone is talking
    lexical: np.ndarray      # mean word length (proxy for word difficulty)


# ---------------------------------------------------------------- decoding helpers
def read_gray_frames(video_path: str, fps: float) -> np.ndarray:
    cmd = [
        "ffmpeg", "-v", "error", "-i", video_path,
        "-vf", f"fps={fps},scale={FRAME_W}:{FRAME_H},format=gray",
        "-f", "rawvideo", "-",
    ]
    raw = subprocess.run(cmd, check=True, capture_output=True).stdout
    frames = np.frombuffer(raw, dtype=np.uint8)
    n = frames.size // (FRAME_W * FRAME_H)
    return frames[: n * FRAME_W * FRAME_H].reshape(n, FRAME_H, FRAME_W).astype(np.float32) / 255.0


def read_wav_mono(path: str) -> tuple[np.ndarray, int]:
    with wave.open(path, "rb") as w:
        sr = w.getframerate()
        ch = w.getnchannels()
        data = np.frombuffer(w.readframes(w.getnframes()), dtype=np.int16).astype(np.float32) / 32768.0
    if ch > 1:
        data = data.reshape(-1, ch).mean(axis=1)
    return data, sr


def _z(x: np.ndarray) -> np.ndarray:
    x = np.asarray(x, dtype=np.float64)
    sd = x.std()
    return (x - x.mean()) / sd if sd > 1e-8 else np.zeros_like(x)


def _smooth(x: np.ndarray, sigma_steps: float) -> np.ndarray:
    if sigma_steps <= 0 or x.size < 3:
        return x
    r = int(max(1, round(3 * sigma_steps)))
    k = np.exp(-0.5 * (np.arange(-r, r + 1) / sigma_steps) ** 2)
    k /= k.sum()
    return np.convolve(np.pad(x, r, mode="edge"), k, mode="valid")


def _resample(src_t: np.ndarray, src: np.ndarray, dst_t: np.ndarray) -> np.ndarray:
    if src.size == 0:
        return np.zeros_like(dst_t)
    if src.size == 1:
        return np.full_like(dst_t, src[0])
    return np.interp(dst_t, src_t, src)


# ------------------------------------------------------------------- extraction
def extract_features(media: MediaInput, step: float = 0.5) -> Features:
    n = max(1, int(np.ceil(media.duration_s / step)))
    t = np.arange(n) * step
    zeros = np.zeros(n)

    motion, cuts, complexity = zeros.copy(), zeros.copy(), zeros.copy()
    if media.video_path:
        fps = 1.0 / step * 2  # 2 frames per step for stable diffs
        frames = read_gray_frames(media.video_path, fps)
        if len(frames) >= 2:
            ft = np.arange(len(frames)) / fps
            diff = np.abs(np.diff(frames, axis=0)).mean(axis=(1, 2))
            diff = np.concatenate([[diff[0]], diff])
            # Histogram distance for hard-cut detection.
            hists = np.stack([np.histogram(f, bins=16, range=(0, 1))[0] for f in frames]).astype(np.float64)
            hists /= hists.sum(axis=1, keepdims=True) + 1e-9
            hd = np.concatenate([[0.0], 0.5 * np.abs(np.diff(hists, axis=0)).sum(axis=1)])
            # A hard cut changes either the tonal histogram or (for shots with
            # similar tones) almost every pixel at once; motion changes neither as abruptly.
            thr = max(0.25, float(np.median(hd) + 4 * np.std(hd)))
            dthr = max(0.12, float(np.median(diff) + 8 * np.std(diff)))
            cut_frames = ((hd > thr) | (diff > dthr)).astype(np.float64)
            gy, gx = np.gradient(frames, axis=(1, 2))
            edges = (np.hypot(gx, gy) > 0.08).mean(axis=(1, 2))
            motion = _resample(ft, diff, t)
            complexity = _resample(ft, edges, t)
            idx = np.clip(np.round(ft[cut_frames > 0] / step).astype(int), 0, n - 1)
            cuts[idx] = 1.0

    loudness, onset = zeros.copy(), zeros.copy()
    if media.audio_path:
        audio, sr = read_wav_mono(media.audio_path)
        hop = int(sr * step / 4)
        if audio.size > hop:
            nfr = audio.size // hop
            fr = audio[: nfr * hop].reshape(nfr, hop)
            rms = np.sqrt((fr ** 2).mean(axis=1) + 1e-10)
            logr = 20 * np.log10(rms + 1e-6)
            spec = np.abs(np.fft.rfft(fr * np.hanning(hop), axis=1))
            flux = np.concatenate([[0.0], np.maximum(np.diff(np.log1p(spec), axis=0), 0).mean(axis=1)])
            at = np.arange(nfr) * hop / sr
            loudness = _resample(at, logr, t)
            onset = _resample(at, flux, t)

    speech_on, speech_rate, lexical = zeros.copy(), zeros.copy(), zeros.copy()
    for w in media.words:
        i0, i1 = int(w.start / step), int(np.ceil(w.end / step))
        speech_on[max(0, i0):min(n, max(i1, i0 + 1))] = 1.0
        ic = min(n - 1, max(0, int((w.start + w.end) / 2 / step)))
        speech_rate[ic] += 1.0
        lexical[ic] = max(lexical[ic], len(w.text.strip(".,!?;:\"'")))
    speech_rate = _smooth(speech_rate / step, 2.0 / step)
    lexical = _smooth(lexical, 2.0 / step)

    return Features(t, motion, cuts, complexity, loudness, onset, speech_rate, speech_on, lexical)


def features_to_networks(f: Features, step: float = 0.5) -> np.ndarray:
    """Mix z-scored features into (N, 7) pseudo-network signals (YEO7 order)."""
    n = f.t.size
    # Novelty: each cut / strong onset injects attention that decays (tau 3 s).
    decay = np.exp(-step / 3.0)
    novelty_src = f.cuts + 0.5 * (_z(f.onset) > 2.0)
    novelty = np.zeros(n)
    since = np.zeros(n)
    acc, last = 0.0, 0.0
    for i in range(n):
        acc = acc * decay + novelty_src[i]
        novelty[i] = acc
        last = 0.0 if novelty_src[i] > 0 else last + step
        since[i] = last
    habituation = np.clip(since / 8.0, 0, 2.5)  # attention erodes after ~8 s of sameness

    motion, cplx = _z(f.motion), _z(f.complexity)
    loud, ons = _z(f.loudness), _z(f.onset)
    rate, lex = _z(f.speech_rate), _z(f.lexical)
    speech = f.speech_on
    comfortable = 2.6  # words/s ~ 155 wpm
    overspeed = np.clip(f.speech_rate - comfortable, 0, None)
    silence = _smooth((1 - speech) * (loud < -0.5), 2.0 / step)
    cut_rate = _smooth(f.cuts, 2.0 / step) * (1.0 / step)

    nets = np.zeros((n, 7))
    nets[:, YEO7.index("Visual")] = 0.6 * motion + 0.4 * cplx
    nets[:, YEO7.index("SomMot")] = 0.6 * loud + 0.4 * (2 * speech - 1)
    nets[:, YEO7.index("DorsAttn")] = 0.8 * _z(novelty) + 0.3 * motion - 0.6 * habituation
    nets[:, YEO7.index("SalVentAttn")] = 0.6 * ons + 0.4 * _z(np.abs(np.gradient(f.loudness)))
    nets[:, YEO7.index("Limbic")] = 0.5 * _z(_smooth(f.loudness, 4 / step)) + 0.3 * ons - 0.3 * silence
    nets[:, YEO7.index("Cont")] = (
        0.5 * rate + 0.3 * cplx + 0.3 * lex + 0.6 * overspeed + 0.4 * _z(cut_rate) * speech
    )
    nets[:, YEO7.index("Default")] = 0.7 * speech - 0.6 * overspeed - 0.4 * silence - 0.2 * cplx
    # AV coupling proxy: Visual and SomMot co-vary when on-screen motion tracks sound.
    return np.stack([_smooth(nets[:, j], 1.0 / step) for j in range(7)], axis=1).astype(np.float32)


def scene_track(media: MediaInput, times: np.ndarray) -> dict:
    """Measured, engine-independent annotations for the editor timeline:
    hard cuts, and motion / loudness / speech pace on the output grid.
    Motion and loudness are scaled 0-100 within the video (relative)."""
    try:
        f = extract_features(media)
    except Exception:  # noqa: BLE001 - annotations are optional
        return {"cuts": [], "motion": [], "loudness": [], "speech_rate": []}

    def rel(x: np.ndarray) -> list[float]:
        if not np.any(x):
            return [0.0] * len(times)
        y = _resample(f.t, x, times)
        lo, hi = np.percentile(x, 5), np.percentile(x, 95)
        return [round(float(v), 1) for v in np.clip((y - lo) / ((hi - lo) or 1) * 100, 0, 100)]

    cut_t = f.t[f.cuts > 0]
    cuts = [round(float(c), 2) for i, c in enumerate(cut_t) if i == 0 or c - cut_t[i - 1] > 0.75]
    return {
        "cuts": cuts,
        "motion": rel(f.motion),
        "loudness": rel(f.loudness) if np.any(f.loudness) else [0.0] * len(times),
        "speech_rate": [round(float(v), 2) for v in _resample(f.t, f.speech_rate, times)],
    }
