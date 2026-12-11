"""Runtime for Tiny-TRIBE v3 (OnePunchMonk101010/tribev2-distilled).

prepare() = CPU work (decode, processors); infer() = forward passes on any
device. app.py runs infer() inside @spaces.GPU so the GPU window holds only
network compute.

Only `models/encoder_adapter.py` imports this module.

What the released model expects (mirrors tiny_tribe/extract_features_v3.py):
  * one clip -> T=5 timesteps
  * video: 5 frames sampled uniformly across the clip, RGB, resized to 256x256,
    then MobileViTImageProcessor -> MobileViT-S `pooler_output` (640-d)
  * audio: 16 kHz mono clip -> WhisperFeatureExtractor (pads to 30 s) ->
    Whisper-tiny encoder `last_hidden_state` (1500x384), linearly
    interpolated to 5 steps (padding included, exactly as in training)
  * text: zeros (the model was trained with zero text features)
  * all features round-tripped through float16, as they were stored
  * subject_id 0
  * output: (B, n_vertices, 5). n_vertices is read from the checkpoint; the
    400-"parcel" release is the mean of 51 *consecutive* fsaverage5 vertices
    (see `atlas_mapper` space "fsaverage5_chunk<N>").

Clip length is not stated in the repo. The teacher (TRIBE v2) emits ~1 step/s
and each training clip has 5 steps, so we feed 5 s clips => 1 s per step.
"""
from __future__ import annotations

import importlib.util
import logging
import inspect
import io
import os
import pickle
import subprocess
import types
import urllib.request
from dataclasses import dataclass

import numpy as np

REPO_ID = os.getenv("NEUROCUT_TINY_TRIBE_REPO", "OnePunchMonk101010/tribev2-distilled")
CKPT_FILE = os.getenv("NEUROCUT_TINY_TRIBE_CKPT", "checkpoints/best-epoch=052-val/pearson_r=0.7278.ckpt")
CODE_URL = os.getenv(
    "NEUROCUT_TINY_TRIBE_CODE_URL",
    "https://raw.githubusercontent.com/OnePunchMonk/tiny-tribe/main/tiny_tribe/v3_model.py",
)
TORCH_THREADS = int(os.getenv("NEUROCUT_TORCH_THREADS", "2"))
CACHE_DIR = os.path.expanduser(os.getenv("NEUROCUT_CACHE_DIR", "~/.cache/neurocut"))

_log = logging.getLogger("neurocut")

CLIP_S = 5.0
TARGET_T = 5
SR = 16_000
FRAME = 256
TEXT_DIM = 384


@dataclass
class PreparedClip:
    """CPU-prepared inputs for one video; holds no model state (cheap to hand to a GPU worker)."""

    windows: list[tuple[float, float]]
    duration: float
    pixel_values: object | None   # torch.Tensor (n_unique_frames, 3, H, W)
    frame_index: np.ndarray | None  # (B, 5) rows into pixel_values
    mel: object | None            # torch.Tensor (B, 80, 3000)
    frame_times: np.ndarray | None = None  # (n_unique_frames,) seconds of each pixel_values row
    view: dict | None = None  # part of the frame the image model sees (fractions)


class TinyTribeLoadError(RuntimeError):
    """Weights / code / backbones could not be loaded."""


# ----------------------------------------------------------- safe unpickling
_SAFE_BUILTINS = {"set", "frozenset", "slice", "complex", "int", "float", "bool", "str",
                  "bytes", "bytearray", "list", "dict", "tuple", "range"}


class _Stub(dict):
    """Stand-in for any non-whitelisted class in the checkpoint (e.g. Lightning's
    AttributeDict, optimizer/scheduler objects). Never executes their code."""

    def __init__(self, *args, **kwargs):
        super().__init__()

    def __setstate__(self, state):
        if isinstance(state, dict):
            self.update(state)

    def __call__(self, *args, **kwargs):
        return _Stub()


def _stub_factory(*args, **kwargs):
    return _Stub()


class _SafeUnpickler(pickle.Unpickler):
    def find_class(self, module, name):
        if module == "builtins" and name in _SAFE_BUILTINS:
            return super().find_class(module, name)
        if module == "collections" and name in {"OrderedDict", "defaultdict"}:
            return super().find_class(module, name)
        if module == "copyreg" and name in {"_reconstructor", "__newobj__"}:
            if name == "_reconstructor":
                return lambda cls, base, state: cls() if cls is _Stub else base.__new__(cls)
            return lambda cls, *a: _Stub() if cls is _Stub else cls.__new__(cls, *a)
        if module == "torch._utils" and name.startswith("_rebuild"):
            return super().find_class(module, name)
        if module == "torch" and (name.endswith("Storage") or name in {"Size", "device", "dtype"}
                                   or name in {"float32", "float16", "bfloat16", "int64", "long"}):
            return super().find_class(module, name)
        if module == "torch.storage" and name in {"UntypedStorage", "TypedStorage", "_load_from_bytes"}:
            return super().find_class(module, name)
        if module in {"numpy.core.multiarray", "numpy._core.multiarray"} and name in {"scalar", "_reconstruct"}:
            return super().find_class(module, name)
        if module == "numpy" and name in {"dtype", "ndarray"}:
            return super().find_class(module, name)
        if module.startswith("numpy.dtypes"):
            return super().find_class(module, name)
        return _Stub if name[:1].isupper() else _stub_factory


def _safe_pickle_module() -> types.ModuleType:
    mod = types.ModuleType("neurocut_safe_pickle")
    mod.__dict__.update({k: getattr(pickle, k) for k in dir(pickle) if not k.startswith("__")})
    mod.Unpickler = _SafeUnpickler
    mod.load = lambda f, **kw: _SafeUnpickler(f, **kw).load()
    mod.loads = lambda b, **kw: _SafeUnpickler(io.BytesIO(b), **kw).load()
    return mod


def load_checkpoint(path: str) -> dict:
    """Load a (Lightning) checkpoint on CPU without executing foreign code."""
    import torch

    try:
        return torch.load(path, map_location="cpu", weights_only=True)
    except Exception:  # noqa: BLE001 - hparams usually hold non-tensor classes
        return torch.load(path, map_location="cpu", weights_only=False, pickle_module=_safe_pickle_module())


# ------------------------------------------------------- architecture rebuild
def student_state_dict(ckpt: dict) -> dict:
    sd = ckpt.get("state_dict", ckpt)
    inner = {k[len("model."):]: v for k, v in sd.items() if k.startswith("model.")}
    return inner or dict(sd)


def infer_kwargs(model_cls, sd: dict, hparams: dict) -> dict:
    """Constructor kwargs from tensor shapes (authoritative) + saved hparams."""
    params = set(inspect.signature(model_cls.__init__).parameters) - {"self"}
    kw = {k: v for k, v in dict(hparams or {}).items() if k in params and isinstance(v, (int, float))}
    if "n_parcels" in (hparams or {}) and "n_vertices" in params:
        kw.setdefault("n_vertices", int(hparams["n_parcels"]))

    def shape(key):
        return tuple(sd[key].shape) if key in sd else None

    if s := shape("vertex_proj.weight"):
        kw["n_vertices"], kw["hidden_dim"] = s
    if s := shape("film.gamma.weight"):
        kw["n_subjects"] = s[0]
    if s := shape("text_time_embed.weight"):
        kw["max_seq_len"] = s[0]
    if s := shape("text_proj.net.1.weight"):
        kw["proj_inter"], kw["text_dim"] = s
    if s := shape("audio_proj.net.1.weight"):
        kw["audio_dim"] = s[1]
    if s := shape("video_proj.net.1.weight"):
        kw["video_dim"] = s[1]
    layers = {int(k.split(".")[1]) for k in sd if k.startswith("layers.")}
    if layers:
        kw["num_layers"] = max(layers) + 1
    w1 = next((v for k, v in sd.items() if k.startswith("layers.0.") and k.endswith(".w1")), None)
    if w1 is not None and w1.dim() == 3:
        kw["num_experts"] = int(w1.shape[0])
        kw["ff_mult"] = max(1, int(w1.shape[2]) // int(w1.shape[1]))
    # Not recoverable from shapes: fall back to the Lightning trainer defaults.
    kw.setdefault("num_heads", 4)
    kw.setdefault("top_k", 2)
    return {k: v for k, v in kw.items() if k in params}


# ------------------------------------------------------------- frame / audio
def sample_frames(video_path: str, duration: float) -> tuple[np.ndarray, float]:
    """All frames at 5 fps (5 per clip), RGB, 256x256 -> (N, 256, 256, 3) uint8."""
    fps = TARGET_T / CLIP_S
    cmd = ["ffmpeg", "-v", "error", "-i", video_path, "-t", f"{duration:.3f}",
           "-vf", f"fps={fps},scale={FRAME}:{FRAME}:flags=bilinear,format=rgb24",
           "-f", "rawvideo", "-"]
    raw = subprocess.run(cmd, check=True, capture_output=True).stdout
    n = len(raw) // (FRAME * FRAME * 3)
    return np.frombuffer(raw[: n * FRAME * FRAME * 3], np.uint8).reshape(n, FRAME, FRAME, 3), fps


def clip_windows(duration: float) -> list[tuple[float, float]]:
    """5 s windows; the last one is right-aligned so every clip is a full 5 s."""
    if duration <= CLIP_S:
        return [(0.0, duration)]
    starts = list(np.arange(0.0, duration - CLIP_S + 1e-6, CLIP_S))
    if starts[-1] + CLIP_S < duration - 1e-6:
        starts.append(duration - CLIP_S)
    return [(float(s), float(s) + CLIP_S) for s in starts]


# --------------------------------------------------------------------- runtime
class TinyTribeRuntime:
    def __init__(self, model_code_path: str | None = None, ckpt_path: str | None = None,
                 backbones: tuple | None = None) -> None:
        import torch

        torch.set_num_threads(TORCH_THREADS)
        self.torch = torch
        try:
            v3 = self._import_model_code(model_code_path)
            ckpt = load_checkpoint(ckpt_path or self._download_ckpt())
            sd = student_state_dict(ckpt)
            hp = ckpt.get("hyper_parameters", {}) if isinstance(ckpt, dict) else {}
            kwargs = infer_kwargs(v3.TinyTribeV3, sd, hp)
            model = v3.TinyTribeV3(**kwargs)
            result = model.load_state_dict(sd, strict=False)
            if result.missing_keys:
                raise TinyTribeLoadError(f"checkpoint is missing {len(result.missing_keys)} weights, "
                                         f"e.g. {result.missing_keys[:3]}")
            self.model = model.eval()
            self.n_vertices = int(kwargs["n_vertices"])
            self.kwargs = kwargs
            self.backbones = backbones or self._load_backbones()
        except TinyTribeLoadError:
            raise
        except Exception as exc:  # noqa: BLE001
            raise TinyTribeLoadError(f"{type(exc).__name__}: {exc}") from exc

    # --- loading -------------------------------------------------------------
    @staticmethod
    def _import_model_code(path: str | None):
        if path is None:
            os.makedirs(CACHE_DIR, exist_ok=True)
            path = os.path.join(CACHE_DIR, "tiny_tribe_v3_model.py")
            if not os.path.exists(path):
                urllib.request.urlretrieve(CODE_URL, path)
        spec = importlib.util.spec_from_file_location("tiny_tribe_v3_model", path)
        mod = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(mod)
        return mod

    @staticmethod
    def _download_ckpt() -> str:
        from huggingface_hub import HfApi, hf_hub_download

        try:
            return hf_hub_download(REPO_ID, CKPT_FILE)
        except Exception:  # noqa: BLE001 - filename moved: pick best-scoring .ckpt
            files = [f for f in HfApi().list_repo_files(REPO_ID) if f.endswith((".ckpt", ".pt", ".pth"))]
            if not files:
                raise
            return hf_hub_download(REPO_ID, sorted(files)[-1])

    @staticmethod
    def _load_backbones():
        from transformers import (MobileViTForImageClassification, MobileViTImageProcessor,
                                  WhisperFeatureExtractor, WhisperModel)

        proc = MobileViTImageProcessor.from_pretrained("apple/mobilevit-small")
        # Same checkpoint as before: the classifier head is included in it, so
        # object labels cost no extra download. Features still come from the
        # base model's pooler_output, exactly as in training.
        vit = MobileViTForImageClassification.from_pretrained("apple/mobilevit-small").eval()
        fe = WhisperFeatureExtractor.from_pretrained("openai/whisper-tiny")
        enc = WhisperModel.from_pretrained("openai/whisper-tiny").encoder.eval()
        return proc, vit, fe, enc

    # --- CPU preparation (outside any GPU reservation) --------------------------
    def prepare(self, video_path: str | None, audio: np.ndarray | None, duration: float) -> PreparedClip:
        """Decode frames/audio and run the (numpy) processors. Pure CPU work."""
        proc, _, fe, _ = self.backbones
        torch = self.torch
        windows = clip_windows(duration)
        pixel_values = frame_index = mel = frame_times = view = None
        if video_path:
            frames, fps = sample_frames(video_path, duration)
            if len(frames):
                frame_index = np.array([[min(len(frames) - 1, int(round((s + k * (e - s) / TARGET_T) * fps)))
                                         for k in range(TARGET_T)] for s, e in windows])
                used = np.unique(frame_index)
                pixel_values = torch.cat([proc(images=list(frames[used[i:i + 32]]), return_tensors="pt")
                                          ["pixel_values"] for i in range(0, len(used), 32)])
                frame_index = np.searchsorted(used, frame_index)  # -> rows of pixel_values
                frame_times = used.astype(np.float64) / fps
                view = view_box(proc)
        if audio is not None and audio.size:
            clips = [audio[int(s * SR):int(e * SR)].astype(np.float32) for s, e in windows]
            mel = fe(clips, sampling_rate=SR, return_tensors="pt")["input_features"]  # (B, 80, 3000)
        return PreparedClip(windows, duration, pixel_values, frame_index, mel, frame_times, view)

    # --- network forward passes (the only part that needs the GPU) ------------
    def infer(self, clips: list[PreparedClip], device: str = "cpu") -> list[tuple]:
        """Returns (times, activations, objects, extras) per clip.

        objects: image classifier's top labels per sampled frame, each with a
                 coarse "focus" map (where in the frame the top label's evidence is).
        extras:  {"drivers": {"times", "picture"}, "view": {...}}; any part that
                 fails is simply left out, it never fails the analysis.
        """
        torch = self.torch
        F = torch.nn.functional
        _, vit, _, enc = self.backbones
        base = getattr(vit, "mobilevit", vit)
        head = getattr(vit, "classifier", None)
        id2label = getattr(getattr(vit, "config", None), "id2label", None) or {}
        nets = (self.model, vit, enc)
        try:
            for m in nets:
                m.to(device)
            results = []
            with torch.no_grad():
                for c in clips:
                    B = len(c.windows)
                    objects: list = []
                    extras: dict = {}
                    if c.pixel_values is not None:
                        outs = [base(pixel_values=c.pixel_values[i:i + 64].to(device))
                                for i in range(0, len(c.pixel_values), 64)]
                        pooled = torch.cat([o.pooler_output for o in outs])
                        vf = pooled[torch.as_tensor(c.frame_index, device=device)]          # (B, 5, 640)
                        if head is not None and c.frame_times is not None:
                            probs = head(pooled).float().softmax(-1).cpu().numpy()
                            focus = None
                            try:
                                fmap = torch.cat([o.last_hidden_state for o in outs]).float().cpu().numpy()
                                w = head.weight.detach().float().cpu().numpy()
                                focus = focus_maps(fmap, w, probs.argmax(-1))
                            except Exception as exc:  # noqa: BLE001 - focus map is optional
                                _log.warning("focus maps skipped: %s", exc)
                                focus = None
                            objects = top_labels(probs, c.frame_times, id2label, focus=focus)
                            if c.view:
                                extras["view"] = c.view
                    else:
                        vf = torch.zeros(B, TARGET_T, 640, device=device)
                    if c.mel is not None:
                        hidden = torch.cat([enc(c.mel[i:i + 16].to(device)).last_hidden_state
                                            for i in range(0, B, 16)])                       # (B, 1500, 384)
                        af = F.interpolate(hidden.transpose(1, 2), size=TARGET_T, mode="linear",
                                           align_corners=False).transpose(1, 2)              # (B, 5, 384)
                    else:
                        af = torch.zeros(B, TARGET_T, 384, device=device)
                    tf = torch.zeros(B, TARGET_T, TEXT_DIM, device=device)
                    # Training stored features as float16: round-trip to match.
                    tf, af, vf = tf.half().float(), af.half().float(), vf.half().float()
                    sid = torch.zeros(B, dtype=torch.long, device=device)
                    pred = self.model(tf, af, vf, sid)["prediction"]
                    full = pred.transpose(1, 2).float().cpu().numpy()                     # (B, 5, n_v)
                    if c.pixel_values is not None and c.mel is not None:
                        try:
                            no_a = self._without(tf, af, vf, sid, drop="audio")
                            no_v = self._without(tf, af, vf, sid, drop="video")
                            share = picture_share(full, no_a, no_v)                          # (B, 5)
                            t_d, d = stitch(c, share[:, :, None])
                            extras["drivers"] = {"times": t_d, "picture": d[:, 0]}
                        except Exception as exc:  # noqa: BLE001 - driver track is optional
                            _log.warning("picture/sound track skipped: %s", exc)
                    results.append((*stitch(c, full), objects, extras))
            return results
        finally:
            if device != "cpu":
                for m in nets:
                    m.to("cpu")

    def _without(self, tf, af, vf, sid, drop: str) -> np.ndarray:
        """Prediction with one input removed, exactly as the model's own training
        did it (`_modality_dropout` zeroes that modality's tokens). Only the small
        student is re-run; the backbones are not. Returns (B, 5, n_v)."""
        m = self.model
        if not callable(getattr(type(m), "_modality_dropout", None)):
            raise TypeError("model has no modality dropout")
        torch = self.torch

        def fixed(t, a, v, _B):
            return t, (torch.zeros_like(a) if drop == "audio" else a), (torch.zeros_like(v) if drop == "video" else v)

        saved = (m.training, getattr(m, "modality_dropout", 0.0), getattr(m, "stoch_depth_max", 0.0))
        try:
            # Top-level flag only: every submodule stays in eval mode. Stochastic
            # depth is switched off so the pass stays deterministic.
            m.training, m.modality_dropout, m.stoch_depth_max = True, 1.0, 0.0
            m._modality_dropout = fixed
            return m(tf, af, vf, sid)["prediction"].transpose(1, 2).float().cpu().numpy()
        finally:
            m.training, m.modality_dropout, m.stoch_depth_max = saved
            m.__dict__.pop("_modality_dropout", None)

    def predict(self, video_path: str | None, audio: np.ndarray | None, duration: float) -> tuple[np.ndarray, np.ndarray]:
        """CPU convenience: prepare + infer one clip."""
        times, acts, _objects, _extras = self.infer([self.prepare(video_path, audio, duration)], "cpu")[0]
        return times, acts


def clean_label(raw: str) -> str:
    """ImageNet names like 'tabby, tabby cat' -> 'tabby cat' (most readable synonym)."""
    parts = [p.strip() for p in str(raw).split(",") if p.strip()]
    if not parts:
        return str(raw)
    best = max(parts, key=lambda p: (len(p.split()) > 1, -len(p))) if len(parts) > 1 else parts[0]
    return best.replace("_", " ")


def top_labels(probs: np.ndarray, times: np.ndarray, id2label: dict, k: int = 3,
               min_p: float = 0.08, focus: list[str] | None = None) -> list[dict]:
    """Top-k labels per sampled frame: [{"t": s, "labels": [{"name", "p"}], "focus"?: hex}]."""
    out = []
    for n, (row, t) in enumerate(zip(probs, times)):
        idx = np.argsort(row)[::-1][:k]
        labels = [{"name": clean_label(id2label.get(int(i), id2label.get(str(int(i)), str(int(i))))),
                   "p": round(float(row[i]), 3)} for i in idx if row[i] >= min_p]
        item = {"t": round(float(t), 2), "labels": labels}
        if focus is not None and n < len(focus) and labels:
            item["focus"] = focus[n]
        out.append(item)
    return out


def focus_maps(fmap: np.ndarray, weight: np.ndarray, classes: np.ndarray) -> list[str]:
    """Class activation maps: (N, C, h, w) last feature map x classifier row of
    each frame's top class -> one hex string per frame (row-major, h*w chars,
    0 = no evidence, f = strongest). Exact for MobileViT: its head is a
    linear layer on the spatial mean of this map."""
    cam = np.einsum("nc,nchw->nhw", weight[np.asarray(classes)], fmap)
    cam = np.maximum(cam, 0.0)
    peak = cam.reshape(len(cam), -1).max(axis=1)
    cam = cam / np.where(peak > 0, peak, 1.0)[:, None, None]
    q = np.clip(np.rint(cam * 15), 0, 15).astype(int)
    return ["".join("0123456789abcdef"[v] for v in m.ravel()) for m in q]


def picture_share(full: np.ndarray, no_audio: np.ndarray, no_video: np.ndarray) -> np.ndarray:
    """How much the prediction leans on the picture vs the sound, 0-100 per step.
    Each input's weight = how far the prediction moves when it is removed."""
    dv = np.abs(full - no_video).mean(axis=-1)
    da = np.abs(full - no_audio).mean(axis=-1)
    tot = dv + da
    return np.where(tot > 1e-9, 100.0 * dv / np.where(tot > 1e-9, tot, 1.0), 50.0)


def view_box(proc) -> dict | None:
    """Fraction of the (square-resized) frame left after the processor's centre crop."""
    try:
        size = getattr(proc, "size", None)
        size = size.get("shortest_edge", size.get("height")) if isinstance(size, dict) else size
        crop = getattr(proc, "crop_size", None)
        crop = crop.get("height") if isinstance(crop, dict) else crop
        if not getattr(proc, "do_center_crop", True) or not size or not crop or crop >= size:
            return {"x0": 0.0, "y0": 0.0, "x1": 1.0, "y1": 1.0}
        m = round((1 - crop / size) / 2, 4)
        return {"x0": m, "y0": m, "x1": round(1 - m, 4), "y1": round(1 - m, 4)}
    except Exception:  # noqa: BLE001
        return None


def stitch(c: PreparedClip, pred: np.ndarray) -> tuple[np.ndarray, np.ndarray]:
    """(B, 5, n_v) window predictions -> (times, (T, n_v)) on a 1 s grid.
    Seconds covered by both the last (right-aligned) window and its neighbour are averaged."""
    step_t = np.array([[s + (k + 0.5) * (e - s) / TARGET_T for k in range(TARGET_T)] for s, e in c.windows])
    grid = np.arange(0.0, max(c.duration, 1.0), 1.0) + 0.5
    acc = np.zeros((grid.size, pred.shape[2]))
    cnt = np.zeros(grid.size)
    for b in range(pred.shape[0]):
        for k in range(TARGET_T):
            g = min(grid.size - 1, int(step_t[b, k]))
            acc[g] += pred[b, k]
            cnt[g] += 1
    filled = cnt > 0
    acts = np.empty_like(acc)
    for j in range(acc.shape[1]):  # interpolate any empty seconds (very short clips)
        acts[:, j] = np.interp(grid, grid[filled], acc[filled, j] / cnt[filled])
    return grid - 0.5, acts.astype(np.float32)
