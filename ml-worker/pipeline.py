"""Orchestration shared by app.py, tests and scripts. No Gradio imports here.

`encode_fn` replaces the single batched encode call; app.py passes one that
prepares on CPU and runs the forward passes inside @spaces.GPU.
"""
from __future__ import annotations

import hashlib
from typing import Callable

import numpy as np

import config
from media.features import scene_track
from media.preprocessor import MediaError, preprocess
from media.script_previs import ScriptError
from media.transcriber import transcribe_with_language
from models import atlas_mapper as am
from models.encoder_adapter import BaseEncoder, EncoderOutput, MediaInput, get_encoder

SCHEMA_VERSION = "1.2"
EncodeFn = Callable[[list[MediaInput]], list[EncoderOutput]]


def _r(x: np.ndarray, nd: int = 1) -> list[float]:
    return [round(float(v), nd) for v in x]


UNCLEAR_P = 0.5      # recogniser confidence below this = "may be hard to catch"
UNCLEAR_GAP_S = 0.4  # neighbouring unclear words closer than this form one phrase
MAX_UNCLEAR = 12


def unclear_words(words) -> list[dict]:
    """Phrases the speech recogniser was unsure about: [{"start", "end", "text", "p"}].
    A recogniser that struggles is a fair proxy for viewers who would too
    (mumbling, music over the voice), but names and jargon also trip it."""
    out: list[dict] = []
    for w in words:
        p = float(getattr(w, "p", 1.0))
        text = w.text.strip(" ,.;:!?\"'()")
        if p >= UNCLEAR_P or sum(ch.isalpha() for ch in text) < 2:
            continue
        if out and w.start - out[-1]["end"] < UNCLEAR_GAP_S:
            last = out[-1]
            last.update(end=round(w.end, 2), text=f"{last['text']} {text}", p=min(last["p"], round(p, 2)))
        else:
            out.append({"start": round(w.start, 2), "end": round(w.end, 2), "text": text, "p": round(p, 2)})
    return sorted(sorted(out, key=lambda u: u["p"])[:MAX_UNCLEAR], key=lambda u: u["start"])


def drivers_on_grid(drivers: dict | None, times: np.ndarray) -> dict | None:
    """Picture-vs-sound share resampled onto the result's time grid (no lag shift:
    it describes the inputs, not the delayed brain response)."""
    if not drivers:
        return None
    try:
        t = np.asarray(drivers["times"], dtype=float) + 0.5  # 1 s bins -> bin centres
        v = np.asarray(drivers["picture"], dtype=float)
        if t.size == 0 or t.size != v.size:
            return None
        return {"picture": _r(np.clip(np.interp(times, t, v), 0, 100))}
    except Exception:  # noqa: BLE001
        return None


def prepare(path: str, vid: str, label: str) -> tuple[MediaInput, dict]:
    pm = preprocess(path)
    words, language = transcribe_with_language(pm.audio_path)
    media = MediaInput(id=vid, duration_s=pm.duration_s, video_path=pm.video_path, audio_path=pm.audio_path,
                       words=words, label=label, content_hash=pm.content_hash, language=language)
    meta = {"truncated": pm.truncated, "original_duration_s": round(pm.original_duration_s, 2)}
    return media, meta


def analyze(medias: list[MediaInput], encoder: BaseEncoder, mode: str,
            encode_fn: EncodeFn | None = None, metas: list[dict] | None = None,
            engine_note: str = "", degraded: bool = False) -> dict:
    outputs = (encode_fn or encoder.encode_batch)(medias)
    series = [am.build_series(o, m.duration_s) for o, m in zip(outputs, medias)]
    med, sd = am.normalisation_stats(series)  # pooled across variants => relative scores
    variants, summaries = [], {}
    for i, (m, s, o) in enumerate(zip(medias, series, outputs)):
        metrics = am.compute_metrics(s, med, sd)
        summary = am.summarize(s.times, metrics)
        summaries[m.id] = summary
        variants.append({
            "id": m.id,
            "label": m.label or f"Cut {m.id}",
            "duration_s": round(m.duration_s, 2),
            "times": _r(s.times, 2),
            "metrics": {k: _r(v) for k, v in metrics.items()},
            "summary": summary,
            "flagged_events": am.detect_anomalies(s.times, metrics, m.words, m.id),
            "transcript": [{"text": w.text, "start": round(w.start, 2), "end": round(w.end, 2)} for w in m.words],
            "speech": {"language": m.language, "unclear": unclear_words(m.words)},
            # Share of the response driven by the picture vs the sound (neural only).
            "drivers": drivers_on_grid(o.drivers, s.times),
            # Part of each frame the image model actually sees (neural only).
            "vision_view": o.view,
            # What is on screen (neural engines only) and measured editing rhythm.
            "objects": [ob for ob in (o.objects or []) if ob["t"] <= m.duration_s + 1e-6],
            "scene": scene_track(m, s.times),
            **((metas or [{}] * len(medias))[i]),
        })
    ranking = am.rank_variants(summaries) if len(medias) > 1 else None
    return {
        "schema_version": SCHEMA_VERSION,
        "mode": mode,
        "engine": {**encoder.describe(), "degraded": degraded, "note": engine_note},
        "metric_labels": am.METRIC_LABELS,
        "variants": variants,
        "ranking": ranking,
        "winner": ranking[0]["id"] if ranking else None,
    }


def analyze_paths(paths: list[str], labels: list[str] | None, mode: str,
                  encoder: BaseEncoder | None = None, encode_fn: EncodeFn | None = None) -> dict:
    paths = [p for p in paths if p]
    if not paths:
        raise MediaError("Upload at least one video.")
    if len(paths) > config.MAX_TOURNAMENT_VARIANTS:
        raise MediaError(f"At most {config.MAX_TOURNAMENT_VARIANTS} cuts per tournament.")
    labels = labels or []
    medias, metas = [], []
    for i, p in enumerate(paths):
        vid = "ABC"[i]
        media, meta = prepare(p, vid, labels[i] if i < len(labels) and labels[i] else f"Cut {vid}")
        medias.append(media)
        metas.append(meta)
    return analyze(medias, encoder or get_encoder(), mode, encode_fn, metas)


def analyze_script(script: str, voice: str | None = None, encoder: BaseEncoder | None = None,
                   encode_fn: EncodeFn | None = None) -> tuple[dict, str]:
    from media.script_previs import build_previs

    pv = build_previs(script, voice)
    media = MediaInput(id="A", duration_s=pv.duration_s, video_path=pv.video_path, audio_path=pv.audio_path,
                       words=pv.words, label="Script draft", content_hash="script:" + hashlib.sha256(script.encode()).hexdigest())
    result = analyze([media], encoder or get_encoder(), "script", encode_fn,
                     [{"tts_engine": pv.tts_engine}])
    return result, pv.video_path


FALLBACK_NOTE = "Neural model unavailable right now - scored with the feature-based CPU engine instead."
QUOTA_NOTE = "GPU quota reached for now - scored with the feature-based CPU engine instead."


def is_quota_error(exc: BaseException) -> bool:
    msg = str(exc).lower()
    return "quota" in msg or "zerogpu" in msg or "gpu task aborted" in msg


def run_with_fallback(fn: Callable, encoder: BaseEncoder, fallback: str = config.FALLBACK_ENCODER,
                      encode_fn: EncodeFn | None = None, **kwargs):
    """Run `fn` on `encoder` (optionally through `encode_fn`, e.g. a @spaces.GPU
    wrapper); on any engine failure rerun on the fallback engine *without*
    encode_fn, so the fallback never touches the GPU.

    User errors (bad media / script) are re-raised untouched. The fallback
    result carries engine.degraded = true and an explanatory note.
    """
    try:
        return fn(encoder=encoder, encode_fn=encode_fn, **kwargs)
    except (MediaError, ScriptError):
        raise
    except Exception as exc:  # noqa: BLE001
        if encoder.name == get_encoder(fallback).name:
            raise
        import logging

        logging.getLogger("neurocut").warning("%s failed (%s); using %s", encoder.name, exc, fallback)
        result = fn(encoder=get_encoder(fallback), **kwargs)
        payload = result[0] if isinstance(result, tuple) else result
        payload["engine"]["degraded"] = True
        payload["engine"]["note"] = QUOTA_NOTE if is_quota_error(exc) else FALLBACK_NOTE
        payload["engine"]["requested"] = encoder.name
        return result
