"""Fast (<10 s) CPU suite. Always runs with MOCK_INFERENCE=true (see conftest)."""
import json

import numpy as np
import pytest

import config
import pipeline
from media import features
from media.preprocessor import MediaError, preprocess, probe
from media.script_previs import ScriptError, build_previs, clean_script, estimate_word_timings, keyword
from models import atlas_mapper as am
from models.encoder_adapter import (YEO7, EncoderOutput, HeuristicEncoder, MediaInput, MockEncoder,
                                    Word, get_encoder)

METRICS = set(am.METRICS)


def _media(dur=40.0, vid="A", label="x", words=None):
    return MediaInput(id=vid, duration_s=dur, label=label, words=words or [])


def test_mock_forced_in_tests():
    assert config.MOCK_INFERENCE
    assert get_encoder("heuristic").name == "mock"


def test_segmentation_never_exceeds_20s():
    calls = []

    class Spy(MockEncoder):
        def encode_segment(self, media, start, end):
            calls.append((start, end))
            return super().encode_segment(media, start, end)

    Spy().encode(_media(57.0))
    assert calls[0] == (0.0, 20.0) and calls[-1][1] == 57.0
    assert all(e - s <= config.SEGMENT_S + 1e-9 for s, e in calls)


def test_resample_to_2s_grid_and_lag_correction():
    acts = np.tile(np.arange(30, dtype=np.float32)[:, None], (1, 7))
    s = am.build_series(EncoderOutput(acts, tr=1.0, space="yeo7", hemodynamic_lag_s=5.0), duration_s=20)
    assert np.allclose(np.diff(s.times), config.OUTPUT_TR)
    # value at stimulus t=0 must come from model sample t=5 (lag removed)
    assert s.nets[0, 0] == pytest.approx(5.0)


def test_parcel_aggregation_by_label_index(monkeypatch):
    idx = np.array([0, 0, 1, 2, 3, 4, 5, 6, -1])
    am.network_weights.cache_clear()
    monkeypatch.setattr(am, "network_index", lambda space: idx)
    acts = np.ones((4, 9), dtype=np.float32)
    acts[:, 1] = 3.0  # Visual = mean(1, 3) = 2
    times, nets = am.to_network_timeseries(EncoderOutput(acts, 2.0, "schaefer1000_7net"))
    assert nets.shape == (4, 7) and nets[0, 0] == pytest.approx(2.0)


def test_chunk_weights_match_tiny_tribe_parcellation():
    # 20484 // 400 = 51 consecutive vertices per chunk; trailing 84 dropped.
    labels = np.full(20484, -1)
    labels[:51] = YEO7.index("Visual")
    labels[51:76] = YEO7.index("Default")
    labels[76:102] = YEO7.index("Cont")
    w = am.chunk_weights(labels, 400)
    assert w.shape == (400, 7)
    assert w[0, YEO7.index("Visual")] == 1.0
    assert w[1, YEO7.index("Default")] == pytest.approx(25 / 51)
    assert w[2].sum() == 0  # all medial wall


def test_schaefer_label_parsing():
    assert am._label_to_net("7Networks_LH_Vis_12") == YEO7.index("Visual")
    assert am._label_to_net("7Networks_RH_SalVentAttn_Med_3") == YEO7.index("SalVentAttn")
    assert am._label_to_net("Background+FreeSurfer_Defined_Medial_Wall") == -1


def test_single_analysis_schema_and_anomalies():
    words = [Word(f"word{i}.", i * 0.5, i * 0.5 + 0.4) for i in range(80)]
    res = pipeline.analyze([_media(40, words=words)], MockEncoder(), "single")
    v = res["variants"][0]
    assert set(v["metrics"]) == METRICS
    assert all(len(arr) == len(v["times"]) for arr in v["metrics"].values())
    assert all(0 <= x <= 100 for arr in v["metrics"].values() for x in arr)
    assert res["ranking"] is None
    # Mock plants an attention dip; detector must find it with transcript context.
    drops = [e for e in v["flagged_events"] if e["type"] == "attention_drop"]
    assert drops and 1 <= len(drops[0]["transcript_context"]) <= 3
    assert len(json.dumps(res)) < 200_000


def test_diagnose_payload_is_small():
    words = [Word("lorem", i * 0.4, i * 0.4 + 0.3) for i in range(220)]
    res = pipeline.analyze([_media(90, words=words)], MockEncoder(), "single")
    events = res["variants"][0]["flagged_events"]
    assert len(events) <= 6
    assert len(json.dumps(events)) < 50_000  # PRD §4: /api/diagnose body < 50 KB


def test_tournament_ranking_is_relative():
    medias = [_media(30, "A", "Fast hook"), _media(30, "B", "Slow hook"), _media(30, "C", "Music drop")]
    calls = []
    enc = MockEncoder()

    def one_shot(ms):
        calls.append(len(ms))
        return enc.encode_batch(ms)

    res = pipeline.analyze(medias, enc, "tournament", encode_fn=one_shot)
    assert calls == [3]  # whole tournament = one batched encode call
    ranks = res["ranking"]
    assert [r["rank"] for r in ranks] == [1, 2, 3]
    assert sum(r["lift"] for r in ranks) == pytest.approx(0, abs=0.2)
    assert res["winner"] == ranks[0]["id"]


def test_transcript_context_three_lines():
    words = estimate_word_timings("One two three. Four five six. Seven eight nine. Ten eleven twelve.")
    lines = am.transcript_lines(words)
    assert len(lines) == 4
    ctx = am.context_for(lines, words[4].start, words[4].end)
    assert ctx == ["One two three.", "Four five six.", "Seven eight nine."]


def test_heuristic_features_to_networks_shapes():
    n = 40
    f = features.Features(
        t=np.arange(n) * 0.5, motion=np.random.rand(n), cuts=(np.arange(n) % 10 == 0).astype(float),
        complexity=np.random.rand(n), loudness=np.random.rand(n), onset=np.random.rand(n),
        speech_rate=np.full(n, 2.0), speech_on=np.ones(n), lexical=np.full(n, 5.0))
    nets = features.features_to_networks(f)
    assert nets.shape == (n, 7) and np.isfinite(nets).all()


def test_preprocess_and_heuristic_on_real_clip(sample_video):
    info = probe(sample_video)
    assert info["has_video"] and info["has_audio"]
    pm = preprocess(sample_video)
    assert pm.audio_path.endswith(".wav") and pm.duration_s == pytest.approx(6.0, abs=0.2)
    media = MediaInput("A", pm.duration_s, pm.video_path, pm.audio_path, content_hash=pm.content_hash)
    feats = features.extract_features(media)
    assert feats.cuts.sum() >= 1  # the testsrc -> red cut at 3 s
    out = HeuristicEncoder().encode(media)
    assert out.activations.shape[1] == 7


def test_preprocess_rejects_garbage(tmp_path):
    bad = tmp_path / "x.mp4"
    bad.write_bytes(b"not a video")
    with pytest.raises(MediaError):
        preprocess(str(bad))


def test_script_limits_and_keyword():
    with pytest.raises(ScriptError):
        clean_script("")
    with pytest.raises(ScriptError):
        clean_script("word " * 251)
    assert keyword("the quick brown elephant") == "ELEPHANT"


def test_script_previs_offline(tmp_path):
    res = build_previs("Stop scrolling. Here is why your hook fails in three seconds.", out_dir=str(tmp_path))
    assert res.tts_engine == "offline-estimate"
    assert probe(res.video_path)["has_video"]
    assert 2 < res.duration_s < 10


def test_transcription_failure_never_fails_analysis(monkeypatch, sample_video):
    from media import transcriber

    pm = preprocess(sample_video)
    monkeypatch.setattr(config, "MOCK_INFERENCE", False)

    class Broken:
        def transcribe(self, audio, **kw):
            assert not isinstance(audio, str)  # waveform, never a path (PyAV-free)
            raise TypeError("open() got an unexpected keyword argument 'metadata_errors'")

    monkeypatch.setattr(transcriber, "_model", lambda: Broken())
    assert transcriber.transcribe(pm.audio_path) == []


def test_result_carries_objects_and_scene_track(sample_video):
    pm = preprocess(sample_video)
    media = MediaInput("A", pm.duration_s, pm.video_path, pm.audio_path, label="clip", content_hash=pm.content_hash)
    res = pipeline.analyze([media], MockEncoder(), "single")
    v = res["variants"][0]
    assert res["schema_version"] == pipeline.SCHEMA_VERSION
    assert v["objects"] and all(o["t"] <= v["duration_s"] for o in v["objects"])
    sc = v["scene"]
    assert any(abs(c - 3.0) < 1.0 for c in sc["cuts"])  # testsrc -> red cut at 3 s
    assert len(sc["motion"]) == len(sc["loudness"]) == len(sc["speech_rate"]) == len(v["times"])
    assert all(0 <= x <= 100 for x in sc["motion"] + sc["loudness"])


def test_cut_detected_when_tones_are_similar(tmp_path):
    import subprocess

    out = tmp_path / "bars.mp4"
    subprocess.run(["ffmpeg", "-loglevel", "error", "-y", "-f", "lavfi", "-i", "testsrc=size=320x180:rate=15:duration=4",
                    "-f", "lavfi", "-i", "smptebars=size=320x180:rate=15:duration=4",
                    "-filter_complex", "[0:v][1:v]concat=n=2:v=1:a=0[v]", "-map", "[v]", str(out)], check=True)
    pm = preprocess(str(out))
    f = features.extract_features(MediaInput("A", pm.duration_s, pm.video_path, pm.audio_path))
    cuts = f.t[f.cuts > 0]
    assert len(cuts) == 1 and abs(cuts[0] - 4.0) < 0.6


def test_unclear_words_merge_into_phrases():
    from models.encoder_adapter import Word

    words = [Word("hello", 0.0, 0.4, 0.95), Word("photophosph", 1.0, 1.6, 0.2), Word("orylation", 1.7, 2.1, 0.35),
             Word("is", 2.2, 2.3, 0.1), Word("great", 2.4, 2.8, 0.99), Word("uh", 5.0, 5.2, 0.3), Word("-", 6, 6.1, 0.0)]
    u = pipeline.unclear_words(words)
    assert [x["text"] for x in u] == ["photophosph orylation is", "uh"]   # 1-letter / no-letter words never start a flag
    assert u[0] == {"start": 1.0, "end": 2.3, "text": "photophosph orylation is", "p": 0.1}


def test_drivers_resampled_to_result_grid():
    d = pipeline.drivers_on_grid({"times": np.arange(6.0), "picture": np.array([0, 20, 40, 60, 80, 100.0])},
                                 np.array([0.0, 2.0, 4.0]))
    assert d == {"picture": [0.0, 30.0, 70.0]}  # 1 s bins are centred on .5
    assert pipeline.drivers_on_grid(None, np.array([0.0])) is None


def test_result_carries_schema_1_2_extras():
    m = MediaInput("A", 12.0, label="x", content_hash="h1")
    r = pipeline.analyze([m], MockEncoder(), "single")
    v = r["variants"][0]
    assert r["schema_version"] == "1.2"
    assert len(v["drivers"]["picture"]) == len(v["times"])
    assert v["vision_view"]["x0"] > 0
    assert all(len(o["focus"]) == 64 for o in v["objects"])
    assert v["speech"] == {"language": None, "unclear": []}
