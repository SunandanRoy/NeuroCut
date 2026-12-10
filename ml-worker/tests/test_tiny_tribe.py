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
