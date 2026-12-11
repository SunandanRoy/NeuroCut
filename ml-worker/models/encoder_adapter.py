"""Unified brain-encoder interface (PRD §3).

Everything downstream (atlas_mapper, pipeline, web) only sees `EncoderOutput`.
Swapping engines is a one-line env change: NEUROCUT_ENCODER=<name>.

Engines
-------
mock       Deterministic synthetic signals. No media decoding. Tests / CI / sandbox.
heuristic  CPU proxy built from measurable stimulus features (cuts, motion,
           loudness, speech rate...). NOT a neural model. Deterministic fallback
           whenever the neural engine is unavailable.
tiny-tribe Tiny-TRIBE v3 distilled from TRIBE v2 (OnePunchMonk101010/tribev2-distilled).
           DEFAULT. Forward passes on ZeroGPU (CPU elsewhere); falls back to
           `heuristic` if weights/backbones fail to load or the GPU call fails.
tribe-v2   Meta TRIBE v2 (facebook/tribev2, CC-BY-NC-4.0 -> non-commercial only).
           Too heavy for CPU; needs a GPU backend.
mirage     EPFL MIRAGE (epfl-neuroai/mirage). Needs the frozen 30B Qwen3-Omni
           backbone (~60-80 GB VRAM) -> paid GPU only. Licence must be verified
           before any commercial use.
"""
from __future__ import annotations

import hashlib
import math
import os
import threading
import time
from abc import ABC, abstractmethod
from dataclasses import dataclass, field

import numpy as np

import config

YEO7 = ("Visual", "SomMot", "DorsAttn", "SalVentAttn", "Limbic", "Cont", "Default")


@dataclass
class Word:
    text: str
    start: float
    end: float
    p: float = 1.0  # speech recogniser's confidence in this word (1.0 = not measured)


@dataclass
class MediaInput:
    id: str
    duration_s: float
    video_path: str | None = None
    audio_path: str | None = None
    words: list[Word] = field(default_factory=list)
    label: str = ""
    content_hash: str = ""
    language: dict | None = None  # {"code", "p"} detected by the speech recogniser


@dataclass
class EncoderOutput:
    """Raw encoder prediction for one media item.

    activations: (T, P) array sampled every `tr` seconds starting at t=0.
    space:       "yeo7" (P=7, columns in YEO7 order), "schaefer1000_7net"
                 (P=1000) or "fsaverage5" (P=20484).
    hemodynamic_lag_s: how far the prediction lags the stimulus; atlas_mapper
                 shifts it back so timestamps line up with the video.
    objects:     optional per-frame image labels [{"t", "labels": [{"name", "p"}]}]
                 from the vision backbone (neural engines only); each may carry
                 "focus", a hex-coded coarse map of where that evidence sits.
    drivers:     optional {"times", "picture"}: 0-100 share of the response
                 driven by the picture (vs the sound), 1 s grid (neural only).
    view:        optional part of the frame the vision backbone sees (fractions).
    """

    activations: np.ndarray
    tr: float
    space: str
    hemodynamic_lag_s: float = 0.0
    objects: list = field(default_factory=list)
    drivers: dict | None = None
    view: dict | None = None


class BaseEncoder(ABC):
    name: str = "base"
    space: str = "yeo7"
    tr: float = 2.0
    hemodynamic_lag_s: float = 0.0
    requires_gpu: bool = False
    is_neural: bool = False
    licence: str = ""

    @abstractmethod
    def encode_segment(self, media: MediaInput, start: float, end: float) -> np.ndarray:
        """Return (T, P) activations for [start, end) sampled every self.tr s."""

    def encode(self, media: MediaInput) -> EncoderOutput:
        # PRD §3: never feed >20 s windows; models have no cross-chunk memory.
        chunks: list[np.ndarray] = []
        start = 0.0
        while start < media.duration_s - 1e-6:
            end = min(start + config.SEGMENT_S, media.duration_s)
            n_expected = max(1, int(math.ceil((end - start) / self.tr - 1e-9)))
            seg = np.asarray(self.encode_segment(media, start, end), dtype=np.float32)
            chunks.append(_fit_length(seg, n_expected))
            start = end
        acts = np.concatenate(chunks, axis=0) if chunks else np.zeros((1, 7), np.float32)
        return EncoderOutput(acts, self.tr, self.space, self.hemodynamic_lag_s)

    def encode_batch(self, medias: list[MediaInput]) -> list[EncoderOutput]:
        """One call for the whole tournament (models load once, shared baseline)."""
        return [self.encode(m) for m in medias]

    # Two-phase API used by app.py for ZeroGPU: everything that can run on CPU
    # happens in prepare_batch() BEFORE a GPU is reserved; infer_batch() holds
    # only the network forward passes. A failure in prepare_batch() therefore
    # never costs GPU quota.
    def prepare_batch(self, medias: list[MediaInput]) -> list:
        return medias

    def infer_batch(self, prepared: list, device: str = "cpu") -> list[EncoderOutput]:
        return self.encode_batch(prepared)

    def describe(self) -> dict:
        return {
            "name": self.name,
            "space": self.space,
            "is_neural": self.is_neural,
            "requires_gpu": self.requires_gpu,
            "licence": self.licence,
        }


def _fit_length(arr: np.ndarray, n: int) -> np.ndarray:
    if arr.shape[0] == n:
        return arr
    if arr.shape[0] > n:
        return arr[:n]
    pad = np.repeat(arr[-1:], n - arr.shape[0], axis=0)
    return np.concatenate([arr, pad], axis=0)


# --------------------------------------------------------------------------- mock
class MockEncoder(BaseEncoder):
    """Smooth deterministic pseudo-signals seeded by the media's identity.

    Deliberately uses a non-2.0 s TR (Algonauts' 1.49 s) so tests exercise the
    resampling path, and plants a mid-video attention dip so anomaly detection
    always has something to find.
    """

    name = "mock"
    tr = 1.49
    licence = "n/a (synthetic)"

    def encode_segment(self, media: MediaInput, start: float, end: float) -> np.ndarray:
        key = media.content_hash or f"{media.id}:{media.label}:{media.duration_s:.2f}"
        seed = int(hashlib.sha256(key.encode()).hexdigest()[:8], 16)
        rng = np.random.default_rng(seed)
        t = np.arange(start, end, self.tr)
        if t.size == 0:
            t = np.array([start])
        out = np.zeros((t.size, 7), dtype=np.float32)
        for j in range(7):
            freqs = rng.uniform(0.02, 0.12, size=3)
            phases = rng.uniform(0, 2 * np.pi, size=3)
            amps = rng.uniform(0.3, 0.9, size=3)
            out[:, j] = sum(a * np.sin(2 * np.pi * f * t + p) for a, f, p in zip(amps, freqs, phases))
        # Planted dip: attention networks fall ~45-60 % through the video.
        dip_c = media.duration_s * rng.uniform(0.45, 0.6)
        dip = np.exp(-0.5 * ((t - dip_c) / 2.5) ** 2)
        out[:, YEO7.index("DorsAttn")] -= 2.2 * dip
        out[:, YEO7.index("SalVentAttn")] -= 1.4 * dip
        out[:, YEO7.index("Cont")] += 1.8 * dip
        return out

    _SCENES = [["person", "microphone", "studio couch"], ["laptop computer", "desk", "monitor"],
               ["golden retriever", "lawn mower", "park bench"], ["leaf", "pot plant", "greenhouse"],
               ["bar chart", "web site", "notebook computer"], ["sunlight", "lakeside", "seashore"]]

    def encode(self, media: MediaInput) -> EncoderOutput:
        out = super().encode(media)
        # Synthetic object labels (1 per second) so Demo Mode shows the track.
        key = media.content_hash or f"{media.id}:{media.label}"
        rng = np.random.default_rng(int(hashlib.sha256(key.encode()).hexdigest()[8:16], 16))
        scene, objects = int(rng.integers(len(self._SCENES))), []
        for t in range(int(np.ceil(media.duration_s))):
            if t and rng.random() < 0.15:
                scene = int(rng.integers(len(self._SCENES)))
            names = self._SCENES[scene]
            ps = np.sort(rng.dirichlet([6, 2, 1]))[::-1]
            objects.append({"t": float(t), "labels": [{"name": n, "p": round(float(p), 3)} for n, p in zip(names, ps)],
                            "focus": _blob_hex(rng.uniform(0.25, 0.75), rng.uniform(0.25, 0.75))})
        out.objects = objects
        # Synthetic picture-vs-sound share (tests only; real values come from the model).
        t = np.arange(int(np.ceil(media.duration_s)), dtype=float)
        ph = rng.uniform(0, 2 * np.pi)
        out.drivers = {"times": t, "picture": np.clip(55 + 25 * np.sin(2 * np.pi * t / 17 + ph), 0, 100)}
        out.view = {"x0": 0.0556, "y0": 0.0556, "x1": 0.9444, "y1": 0.9444}
        return out


def _blob_hex(cx: float, cy: float, n: int = 8) -> str:
    """Synthetic 8x8 focus map (a soft blob) in the same hex format as the real one."""
    g = (np.arange(n) + 0.5) / n
    m = np.exp(-(((g[None, :] - cx) ** 2) + ((g[:, None] - cy) ** 2)) / 0.03)
    return "".join("0123456789abcdef"[round(v * 15)] for v in (m / m.max()).ravel())


# ---------------------------------------------------------------------- heuristic
class HeuristicEncoder(BaseEncoder):
    """CPU stimulus-feature proxy. Interpretable, free, not a neural model."""

    name = "heuristic-cpu"
    tr = 0.5
    licence = "MIT (in-house)"

    def __init__(self) -> None:
        self._cache: dict[str, np.ndarray] = {}

    def _networks(self, media: MediaInput) -> np.ndarray:
        key = media.content_hash or media.id
        if key not in self._cache:
            from media.features import extract_features, features_to_networks

            feats = extract_features(media, step=self.tr)
            self._cache[key] = features_to_networks(feats, step=self.tr)
        return self._cache[key]

    def encode_segment(self, media: MediaInput, start: float, end: float) -> np.ndarray:
        nets = self._networks(media)
        i0 = int(round(start / self.tr))
        i1 = max(i0 + 1, int(math.ceil(end / self.tr - 1e-9)))
        seg = nets[i0:i1]
        return seg if len(seg) else nets[-1:]


# ------------------------------------------------------------------------ neural
class TribeV2Encoder(BaseEncoder):
    """Meta TRIBE v2 adapter. Outputs fsaverage5 vertices (20,484).

    Licence CC-BY-NC-4.0: fine for the free non-commercial MVP, NOT for a paid
    product. API below follows the public README; verify on first GPU run.
    """

    name = "tribe-v2"
    space = "fsaverage5"
    tr = 1.0
    hemodynamic_lag_s = 5.0
    requires_gpu = True
    is_neural = True
    licence = "CC-BY-NC-4.0 (non-commercial)"

    def __init__(self) -> None:
        self._model = None

    def _load(self):
        if self._model is None:
            from tribev2 import TribeModel  # type: ignore

            self._model = TribeModel.from_pretrained("facebook/tribev2", cache_folder="/tmp/tribev2")
        return self._model

    def encode(self, media: MediaInput) -> EncoderOutput:
        # TRIBE v2 does its own internal windowing from an events dataframe, so
        # we pass the whole (<=90 s, pre-compressed) clip in one call.
        model = self._load()
        events = model.get_events_dataframe(video_path=media.video_path)
        preds, _segments = model.predict(events=events)
        return EncoderOutput(np.asarray(preds, dtype=np.float32), self.tr, self.space, self.hemodynamic_lag_s)

    def encode_segment(self, media, start, end):  # pragma: no cover - not used
        raise NotImplementedError


class TinyTribeEncoder(BaseEncoder):
    """Tiny-TRIBE v3 (OnePunchMonk101010/tribev2-distilled).

    Distilled from TRIBE v2: Whisper-tiny + MobileViT-S features -> ~14M-param
    MoE transformer. Weights load on CPU (background warm-up); the forward
    passes run on the ZeroGPU device inside app.py's @spaces.GPU function, or
    on CPU anywhere else. A failed load is remembered and retried after
    NEUROCUT_RETRY_LOAD_S; callers fall back to `heuristic`.
    """

    name = "tiny-tribe"
    space = "fsaverage5_chunk400"
    tr = 1.0
    # TRIBE-family outputs already include the hemodynamic response; the
    # teacher was run on isolated 5 s clips, so no extra shift by default.
    hemodynamic_lag_s = float(os.getenv("NEUROCUT_TINY_TRIBE_LAG_S", "0"))
    requires_gpu = True  # uses the GPU when one is attached; CPU otherwise
    is_neural = True
    licence = "unknown (repo has no LICENSE file) - non-commercial use until clarified"

    def __init__(self) -> None:
        self._runtime = None
        self._error: str | None = None
        self._failed_at = 0.0
        self._lock = threading.Lock()

    @property
    def status(self) -> str:
        if self._runtime is not None:
            return "ready"
        return "failed" if self._error else "not_loaded"

    def load(self):
        """Load (or return) the runtime. Raises TinyTribeLoadError on failure."""
        from models.tiny_tribe_runtime import TinyTribeLoadError, TinyTribeRuntime

        with self._lock:
            if self._runtime is not None:
                return self._runtime
            retry_s = float(os.getenv("NEUROCUT_RETRY_LOAD_S", "600"))
            if self._error and time.time() - self._failed_at < retry_s:
                raise TinyTribeLoadError(self._error)
            try:
                self._runtime = TinyTribeRuntime()
                self._error = None
                self.space = _vertex_space(self._runtime.n_vertices)
                return self._runtime
            except Exception as exc:  # noqa: BLE001
                self._error = str(exc)[:300]
                self._failed_at = time.time()
                raise TinyTribeLoadError(self._error) from exc

    def prepare_batch(self, medias: list[MediaInput]) -> list:
        """CPU only: load (or fail) and preprocess every video before any GPU is reserved."""
        from media.features import read_wav_mono

        rt = self.load()
        return [rt.prepare(m.video_path, read_wav_mono(m.audio_path)[0] if m.audio_path else None, m.duration_s)
                for m in medias]

    def infer_batch(self, prepared: list, device: str = "cpu") -> list[EncoderOutput]:
        rt = self.load()
        return [EncoderOutput(acts, self.tr, _vertex_space(acts.shape[1]), self.hemodynamic_lag_s, objects,
                              extras.get("drivers"), extras.get("view"))
                for _times, acts, objects, extras in rt.infer(prepared, device)]

    def encode_batch(self, medias: list[MediaInput]) -> list[EncoderOutput]:
        return self.infer_batch(self.prepare_batch(medias), "cpu")

    def encode(self, media: MediaInput) -> EncoderOutput:
        return self.encode_batch([media])[0]

    def encode_segment(self, media, start, end):  # pragma: no cover - encode() windows itself
        raise NotImplementedError

    def describe(self) -> dict:
        return {**super().describe(), "status": self.status, "load_error": self._error}


def _vertex_space(n: int) -> str:
    return "fsaverage5" if n == 20484 else f"fsaverage5_chunk{n}"


class MirageAdapter(BaseEncoder):
    """EPFL MIRAGE: 1,000 Schaefer parcels, conditioned on one of 4 subjects."""

    name = "mirage"
    space = "schaefer1000_7net"
    tr = 1.49
    hemodynamic_lag_s = 5.0
    requires_gpu = True
    is_neural = True
    licence = "verify before commercial use (paper is CC-BY-NC-SA-4.0)"

    def encode_segment(self, media, start, end):
        raise NotImplementedError(
            "MIRAGE needs the frozen Qwen3-Omni-30B backbone (~60-80 GB VRAM); it cannot "
            "run on ZeroGPU free tier. Implement against epflneuroailab/mirage when a paid "
            "GPU backend is provisioned."
        )


_REGISTRY: dict[str, type[BaseEncoder]] = {
    "mock": MockEncoder,
    "heuristic": HeuristicEncoder,
    "tribe-v2": TribeV2Encoder,
    "tiny-tribe": TinyTribeEncoder,
    "mirage": MirageAdapter,
}
_INSTANCES: dict[str, BaseEncoder] = {}


def get_encoder(name: str | None = None) -> BaseEncoder:
    name = name or config.ENCODER_NAME
    if config.MOCK_INFERENCE:
        name = "mock"
    if name not in _REGISTRY:
        raise ValueError(f"Unknown encoder '{name}'. Options: {sorted(_REGISTRY)}")
    if name not in _INSTANCES:
        _INSTANCES[name] = _REGISTRY[name]()
    return _INSTANCES[name]
