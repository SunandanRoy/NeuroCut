"""Tiny-TRIBE adapter tests that run without torch or network (CPU sandbox)."""
import io
import pickle
import sys
import types

import pytest

import pipeline
from models import tiny_tribe_runtime as ttr
from models.encoder_adapter import MediaInput, MockEncoder, TinyTribeEncoder


def test_clip_windows_are_5s_and_cover_video():
    assert ttr.clip_windows(3.2) == [(0.0, 3.2)]
    w = ttr.clip_windows(12.0)
    assert w == [(0.0, 5.0), (5.0, 10.0), (7.0, 12.0)]  # last window right-aligned
    assert all(e - s == pytest.approx(5.0) for s, e in w)
    assert ttr.clip_windows(10.0) == [(0.0, 5.0), (5.0, 10.0)]


class _T:  # minimal tensor stand-in exposing .shape / .dim()
    def __init__(self, *shape):
        self.shape = shape

    def dim(self):
        return len(self.shape)


class _FakeV3:
    def __init__(self, text_dim=384, audio_dim=384, video_dim=640, hidden_dim=512, proj_inter=768,
                 num_layers=4, num_heads=8, num_experts=8, top_k=2, ff_mult=2, dropout=0.1,
                 max_seq_len=2048, n_vertices=400, n_subjects=3, tr=1.5):
        pass


def test_infer_kwargs_from_lightning_shapes():
    sd = {
        "vertex_proj.weight": _T(400, 256),
        "film.gamma.weight": _T(1, 256),
        "text_time_embed.weight": _T(2048, 256),
        "text_proj.net.1.weight": _T(768, 384),
        "audio_proj.net.1.weight": _T(768, 384),
        "video_proj.net.1.weight": _T(768, 640),
        "layers.0.ffn.w1": _T(4, 256, 512),
        "layers.1.attn.in_proj_weight": _T(768, 256),
    }
    kw = ttr.infer_kwargs(_FakeV3, sd, {"num_heads": 4, "lr": 1e-3, "dropout": 0.3})
    assert kw["n_vertices"] == 400 and kw["hidden_dim"] == 256 and kw["n_subjects"] == 1
    assert kw["num_layers"] == 2 and kw["num_experts"] == 4 and kw["ff_mult"] == 2
    assert kw["num_heads"] == 4 and "lr" not in kw


def test_student_state_dict_strips_lightning_prefix():
    sd = ttr.student_state_dict({"state_dict": {"model.a": 1, "model.b.c": 2, "kd_loss.x": 3}})
    assert sd == {"a": 1, "b.c": 2}


def test_safe_unpickler_stubs_foreign_classes_and_blocks_code():
    mod = types.ModuleType("lightning_fake")

    class AttributeDict(dict):
        pass

    AttributeDict.__module__ = "lightning_fake"
    AttributeDict.__qualname__ = "AttributeDict"
    mod.AttributeDict = AttributeDict
    sys.modules["lightning_fake"] = mod
    try:
        blob = pickle.dumps({"hyper_parameters": AttributeDict(n_vertices=400, hidden_dim=256)})
    finally:
        del sys.modules["lightning_fake"]
    out = ttr._safe_pickle_module().loads(blob)
    assert dict(out["hyper_parameters"]) == {"n_vertices": 400, "hidden_dim": 256}

    class Evil:
        def __reduce__(self):
            import os
            return (os.system, ("echo pwned",))

    loaded = ttr._safe_pickle_module().load(io.BytesIO(pickle.dumps(Evil())))
    assert isinstance(loaded, ttr._Stub)  # os.system was never resolved


def test_load_failure_is_remembered(monkeypatch):
    calls = []

    class Boom:
        def __init__(self):
            calls.append(1)
            raise RuntimeError("weights unavailable")

    monkeypatch.setattr(ttr, "TinyTribeRuntime", Boom)
    enc = TinyTribeEncoder()
    for _ in range(2):
        with pytest.raises(ttr.TinyTribeLoadError):
            enc.load()
    assert len(calls) == 1 and enc.status == "failed"
    assert enc.describe()["load_error"] == "weights unavailable"


def test_pipeline_falls_back_when_neural_engine_fails(monkeypatch):
    class Boom:
        def __init__(self):
            raise RuntimeError("no weights")

    monkeypatch.setattr(ttr, "TinyTribeRuntime", Boom)
    media = MediaInput("A", 20.0, label="x")
    res = pipeline.run_with_fallback(
        lambda encoder, encode_fn=None, **_: pipeline.analyze([media], encoder, "single", encode_fn),
        TinyTribeEncoder())
    assert res["engine"]["degraded"] is True
    assert res["engine"]["requested"] == "tiny-tribe"
    assert res["engine"]["name"] == MockEncoder.name  # fallback (mock under MOCK_INFERENCE)


def test_user_errors_are_not_masked_by_fallback():
    from media.preprocessor import MediaError

    def bad(encoder, **_):
        raise MediaError("too long")

    with pytest.raises(MediaError):
        pipeline.run_with_fallback(bad, TinyTribeEncoder())


# ----------------------------------------------------------------- ZeroGPU quota
def test_no_gpu_request_when_model_failed_to_load(monkeypatch):
    class Boom:
        def __init__(self):
            raise RuntimeError("weights unavailable")

    monkeypatch.setattr(ttr, "TinyTribeRuntime", Boom)
    enc = TinyTribeEncoder()
    gpu_calls = []

    def encode_fn(medias):  # mirrors app._encode: CPU prepare, then the GPU call
        prepared = enc.prepare_batch(medias)
        gpu_calls.append(1)
        return enc.infer_batch(prepared, "cuda")

    media = MediaInput("A", 20.0, label="x")
    res = pipeline.run_with_fallback(
        lambda encoder, encode_fn=None, **_: pipeline.analyze([media], encoder, "single", encode_fn),
        enc, encode_fn=encode_fn)
    assert gpu_calls == []  # quota never touched
    assert res["engine"]["degraded"] is True


def test_quota_error_falls_back_without_retrying_gpu():
    calls = []

    def encode_fn(medias):
        calls.append(len(medias))
        raise RuntimeError("ZeroGPU quota exceeded: you have exceeded your GPU quota")

    media = MediaInput("A", 20.0, label="x")
    res = pipeline.run_with_fallback(
        lambda encoder, encode_fn=None, **_: pipeline.analyze([media], encoder, "single", encode_fn),
        TinyTribeEncoder(), encode_fn=encode_fn)
    assert calls == [1]  # one GPU attempt, fallback ran on CPU
    assert res["engine"]["note"] == pipeline.QUOTA_NOTE


def test_app_declares_exactly_one_30s_gpu_function():
    import pathlib
    import re

    import config

    src = (pathlib.Path(__file__).parents[1] / "app.py").read_text()
    assert len(re.findall(r"^@GPU\(", src, flags=re.M)) == 1
    assert "@GPU(duration=config.GPU_DURATION_S)" in src
    assert config.GPU_DURATION_S == 30
    assert "xlarge" not in src.replace("never xlarge", "")


# ------------------------------------------------------------ object labels
def test_top_labels_and_clean_names():
    import numpy as np

    id2label = {0: "tabby, tabby cat", 1: "golden retriever", 2: "laptop, laptop computer"}
    probs = np.array([[0.7, 0.25, 0.05], [0.1, 0.1, 0.8]])
    out = ttr.top_labels(probs, np.array([0.0, 1.0]), id2label)
    assert out[0]["t"] == 0.0
    assert [l["name"] for l in out[0]["labels"]] == ["tabby cat", "golden retriever"]  # 0.05 < min_p
    assert out[1]["labels"][0] == {"name": "laptop computer", "p": 0.8}


# ------------------------------------------------ hidden-feature helpers (1.2)
import numpy as np


def test_focus_map_points_at_the_evidence():
    fmap = np.zeros((2, 4, 8, 8))
    fmap[0, 1, 2, 5] = 3.0   # frame 0: channel 1 fires at row 2, col 5
    fmap[1, 0, 7, 0] = 1.0   # frame 1: channel 0 fires at row 7, col 0
    weight = np.zeros((3, 4))
    weight[2, 1] = 1.0       # class 2 reads channel 1
    weight[0, 0] = 1.0       # class 0 reads channel 0
    maps = ttr.focus_maps(fmap, weight, np.array([2, 0]))
    assert [len(m) for m in maps] == [64, 64]
    assert maps[0].index("f") == 2 * 8 + 5 and maps[0].count("0") == 63
    assert maps[1].index("f") == 7 * 8 + 0
    # Negative evidence is clipped; an all-negative frame is all zeros (no crash).
    assert ttr.focus_maps(-np.ones((1, 4, 8, 8)), weight, np.array([0]))[0] == "0" * 64


def test_picture_share_follows_what_moves_the_prediction():
    full = np.zeros((1, 3, 4))
    no_v = full.copy(); no_v[0, 0] += 3.0   # step 0: removing the picture changes a lot
    no_a = full.copy(); no_a[0, 1] += 3.0   # step 1: removing the sound changes a lot
    share = ttr.picture_share(full, no_a, no_v)
    assert share[0, 0] == 100.0 and share[0, 1] == 0.0 and share[0, 2] == 50.0  # step 2: neither -> even


def test_view_box_from_processor_crop():
    proc = types.SimpleNamespace(size={"shortest_edge": 288}, crop_size={"height": 256, "width": 256},
                                 do_center_crop=True)
    v = ttr.view_box(proc)
    assert v == {"x0": 0.0556, "y0": 0.0556, "x1": 0.9444, "y1": 0.9444}
    assert ttr.view_box(types.SimpleNamespace(size=256, crop_size=256))["x0"] == 0.0


class _Pred:
    def __init__(self, a):
        self.a = a

    def transpose(self, i, j):
        return _Pred(np.swapaxes(self.a, i, j))

    def float(self):
        return self

    def cpu(self):
        return self

    def numpy(self):
        return self.a


class _FakeStudent:
    """Mimics TinyTribeV3's training-only modality-dropout branch."""

    def __init__(self):
        self.training, self.modality_dropout, self.stoch_depth_max = False, 0.3, 0.2

    def _modality_dropout(self, t, a, v, B):  # real one is random; must be replaced
        raise AssertionError("random dropout must never run at inference")

    def __call__(self, t, a, v, sid):
        if self.training and self.modality_dropout > 0:
            t, a, v = self._modality_dropout(t, a, v, len(sid))
        pred = a.sum(-1, keepdims=True) + 10 * v.sum(-1, keepdims=True)  # (B, T, 1)
        return {"prediction": _Pred(np.swapaxes(pred, 1, 2))}           # (B, n_v, T)


def test_without_drops_exactly_one_input_and_restores_the_model():
    rt = ttr.TinyTribeRuntime.__new__(ttr.TinyTribeRuntime)
    rt.torch = types.SimpleNamespace(zeros_like=np.zeros_like)
    rt.model = _FakeStudent()
    t, a, v, sid = np.zeros((1, 5, 2)), np.ones((1, 5, 2)), np.ones((1, 5, 2)), np.zeros(1)
    assert (rt._without(t, a, v, sid, drop="audio") == 20).all()   # only video left: 10 * 2
    assert (rt._without(t, a, v, sid, drop="video") == 2).all()    # only audio left
    m = rt.model
    assert (m.training, m.modality_dropout, m.stoch_depth_max) == (False, 0.3, 0.2)
    assert "_modality_dropout" not in m.__dict__
