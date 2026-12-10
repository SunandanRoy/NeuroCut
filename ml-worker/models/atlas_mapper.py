"""Deterministic neuro-atlas math (PRD §6).

raw encoder output (vertices / parcels / networks)
  -> Yeo-7 network time series            (to_network_timeseries)
  -> lag-corrected, 2.0 s grid            (resample)
  -> 5 cognitive metrics on a 0-100 scale (compute_metrics)
  -> flagged events + summary + ranking   (detect_anomalies / summarize / rank_variants)

Raw parcel numbers never leave this module.
"""
from __future__ import annotations

import functools
import os
import re
import urllib.request
from dataclasses import dataclass

import numpy as np

import config
from models.encoder_adapter import YEO7, EncoderOutput, Word

METRICS = ("attention", "comprehension", "cognitive_load", "emotional_salience", "av_sync")

METRIC_LABELS = {
    "attention": "Attention",
    "comprehension": "Comprehension",
    "cognitive_load": "Cognitive Load",
    "emotional_salience": "Emotional Salience",
    "av_sync": "A/V Synchrony",
}

# Schaefer-2018 label tokens -> Yeo-7 names used here.
_SCHAEFER_TOKEN = {
    "Vis": "Visual", "SomMot": "SomMot", "DorsAttn": "DorsAttn",
    "SalVentAttn": "SalVentAttn", "Limbic": "Limbic", "Cont": "Cont", "Default": "Default",
}

_CBIG = (
    "https://raw.githubusercontent.com/ThomasYeoLab/CBIG/master/stable_projects/"
    "brain_parcellation/Schaefer2018_LocalGlobal/Parcellations/FreeSurfer5.3/"
    "fsaverage5/label/{hemi}.Schaefer2018_1000Parcels_7Networks_order.annot"
)


# ----------------------------------------------------------------- atlas labels
FSAVERAGE5_N = 20484  # 10,242 per hemisphere, lh then rh (TRIBE v2 order)


@functools.lru_cache(maxsize=4)
def network_index(space: str) -> np.ndarray:
    """One YEO7 index per column (-1 = medial wall) for hard-labelled spaces."""
    if space == "yeo7":
        return np.arange(7)
    if space == "schaefer1000_7net":
        from nilearn import datasets  # lazy: only where the atlas is needed

        atlas = datasets.fetch_atlas_schaefer_2018(n_rois=1000, yeo_networks=7)
        labels = [lb.decode() if isinstance(lb, bytes) else str(lb) for lb in atlas.labels]
        labels = [lb for lb in labels if lb.lower() != "background"]
        return np.array([_label_to_net(lb) for lb in labels])
    if space == "fsaverage5":
        import nibabel.freesurfer as fs  # lazy

        cache = os.path.expanduser("~/.cache/neurocut")
        os.makedirs(cache, exist_ok=True)
        idx = []
        for hemi in ("lh", "rh"):
            path = os.path.join(cache, f"{hemi}.schaefer1000_7net.annot")
            if not os.path.exists(path):
                urllib.request.urlretrieve(_CBIG.format(hemi=hemi), path)
            vlabels, _ctab, names = fs.read_annot(path)
            names = [n.decode() if isinstance(n, bytes) else n for n in names]
            lut = np.array([_label_to_net(n) for n in names])
            idx.append(np.where(vlabels >= 0, lut[np.clip(vlabels, 0, None)], -1))
        return np.concatenate(idx)
    raise ValueError(f"Unknown activation space '{space}'")


def chunk_weights(vertex_labels: np.ndarray, n_chunks: int) -> np.ndarray:
    """(n_chunks, 7) soft membership for Tiny-TRIBE's "parcels".

    Tiny-TRIBE's 400 outputs are not atlas parcels: training averaged
    `chunk = 20484 // n` *consecutive* fsaverage5 vertices (trailing vertices
    dropped). Consecutive vertex ids are not guaranteed to be spatially
    contiguous, so each chunk is assigned to networks in proportion to the
    Yeo labels of the vertices it covers, instead of a hard majority vote.
    """
    chunk = vertex_labels.size // n_chunks
    w = np.zeros((n_chunks, 7))
    for i in range(n_chunks):
        lab = vertex_labels[i * chunk:(i + 1) * chunk]
        lab = lab[lab >= 0]
        if lab.size:
            w[i] = np.bincount(lab, minlength=7)[:7] / lab.size
    return w


@functools.lru_cache(maxsize=8)
def network_weights(space: str) -> np.ndarray:
    """(P, 7) column -> network membership weights for any activation space."""
    m = re.fullmatch(r"fsaverage5_chunk(\d+)", space)
    if m:
        return chunk_weights(network_index("fsaverage5"), int(m.group(1)))
    idx = network_index(space)
    w = np.zeros((idx.size, 7))
    valid = idx >= 0
    w[np.flatnonzero(valid), idx[valid]] = 1.0
    return w


def _label_to_net(label: str) -> int:
    m = re.search(r"7Networks_[LR]H_([A-Za-z]+)", label)
    if not m or m.group(1) not in _SCHAEFER_TOKEN:
        return -1
    return YEO7.index(_SCHAEFER_TOKEN[m.group(1)])


# ------------------------------------------------------------- network series
def to_network_timeseries(out: EncoderOutput) -> tuple[np.ndarray, np.ndarray]:
    """(times, (T, 7)) with hemodynamic lag removed."""
    acts = np.asarray(out.activations, dtype=np.float64)
    if out.space == "yeo7":
        nets = acts[:, :7]
    else:
        w = network_weights(out.space)
        if w.shape[0] != acts.shape[1]:
            raise ValueError(f"{out.space}: expected {w.shape[0]} columns, got {acts.shape[1]}")
        nets = (acts @ w) / np.maximum(w.sum(axis=0), 1e-9)  # weighted mean per network
    times = np.arange(nets.shape[0]) * out.tr - out.hemodynamic_lag_s
    return times, nets


def resample(times: np.ndarray, values: np.ndarray, duration_s: float, tr: float = config.OUTPUT_TR):
    grid = np.arange(0.0, max(duration_s, tr) + 1e-9, tr)
    if values.ndim == 1:
        return grid, np.interp(grid, times, values)
    return grid, np.stack([np.interp(grid, times, values[:, j]) for j in range(values.shape[1])], axis=1)


def rolling_corr(a: np.ndarray, b: np.ndarray, win: int) -> np.ndarray:
    n = a.size
    out = np.zeros(n)
    h = max(1, win // 2)
    for i in range(n):
        s, e = max(0, i - h), min(n, i + h + 1)
        x, y = a[s:e], b[s:e]
        if x.size < 3 or x.std() < 1e-8 or y.std() < 1e-8:
            out[i] = 0.0
        else:
            out[i] = float(np.corrcoef(x, y)[0, 1])
    return out


@dataclass
class NetworkSeries:
    times: np.ndarray   # 2.0 s grid
    nets: np.ndarray    # (T, 7) raw (un-normalised) network signals
    av_corr: np.ndarray  # (T,) rolling Visual<->SomMot correlation in [-1, 1]


def build_series(out: EncoderOutput, duration_s: float) -> NetworkSeries:
    times, nets = to_network_timeseries(out)
    # AV coupling is computed at native resolution (6 s window) before resampling.
    win = max(3, int(round(6.0 / out.tr)))
    av = rolling_corr(nets[:, YEO7.index("Visual")], nets[:, YEO7.index("SomMot")], win)
    grid, nets_g = resample(times, nets, duration_s)
    _, av_g = resample(times, av, duration_s)
    return NetworkSeries(grid, nets_g, np.clip(av_g, -1, 1))


# --------------------------------------------------------------------- metrics
def normalisation_stats(series: list[NetworkSeries]) -> tuple[np.ndarray, np.ndarray]:
    """Pooled robust stats. With >1 variant this is what makes A/B scores
    *relative*: every cut is scored against the same pooled baseline."""
    stacked = np.concatenate([s.nets for s in series], axis=0)
    med = np.median(stacked, axis=0)
    mad = np.median(np.abs(stacked - med), axis=0) * 1.4826
    sd = np.where(mad > 1e-8, mad, stacked.std(axis=0) + 1e-8)
    return med, sd


def _score(z: np.ndarray) -> np.ndarray:
    return 100.0 / (1.0 + np.exp(-z / 1.2))


def compute_metrics(s: NetworkSeries, med: np.ndarray, sd: np.ndarray) -> dict[str, np.ndarray]:
    z = (s.nets - med) / sd
    g = {name: z[:, i] for i, name in enumerate(YEO7)}
    return {
        "attention": _score(0.6 * g["DorsAttn"] + 0.4 * g["SalVentAttn"]),
        "comprehension": _score(g["Default"] - 0.25 * np.maximum(g["Cont"] - 1.0, 0)),
        "cognitive_load": _score(g["Cont"] - 0.3 * g["Default"]),
        "emotional_salience": _score(0.6 * g["Limbic"] + 0.4 * g["SalVentAttn"]),
        "av_sync": 50.0 + 50.0 * s.av_corr,
    }


# -------------------------------------------------------------------- anomalies
EVENT_TYPES = {
    "attention_drop": "attention",
    "overload_spike": "cognitive_load",
    "av_decouple": "av_sync",
    "comprehension_dead_zone": "comprehension",
}


def _runs(mask: np.ndarray) -> list[tuple[int, int]]:
    runs, start = [], None
    for i, m in enumerate(mask):
        if m and start is None:
            start = i
        elif not m and start is not None:
            runs.append((start, i - 1))
            start = None
    if start is not None:
        runs.append((start, len(mask) - 1))
    return runs


def transcript_lines(words: list[Word], max_words: int = 9, gap_s: float = 0.6) -> list[dict]:
    lines, cur = [], []
    for w in words:
        if cur and (len(cur) >= max_words or w.start - cur[-1].end > gap_s or cur[-1].text.rstrip()[-1:] in ".!?"):
            lines.append(cur)
            cur = []
        cur.append(w)
    if cur:
        lines.append(cur)
    return [{"text": " ".join(w.text.strip() for w in ln), "start": ln[0].start, "end": ln[-1].end} for ln in lines]


def context_for(lines: list[dict], t0: float, t1: float) -> list[str]:
    if not lines:
        return []
    mid = (t0 + t1) / 2
    best = min(range(len(lines)), key=lambda i: 0 if lines[i]["start"] <= mid <= lines[i]["end"]
               else min(abs(lines[i]["start"] - mid), abs(lines[i]["end"] - mid)))
    return [ln["text"] for ln in lines[max(0, best - 1): best + 2]]


def _baseline(x: np.ndarray, i: int, look: int = 5) -> float:
    prev = x[max(0, i - look): i]
    return float(np.median(prev)) if prev.size else float(np.median(x))


def detect_anomalies(times: np.ndarray, m: dict[str, np.ndarray], words: list[Word],
                     variant_id: str = "A", max_events: int = 6) -> list[dict]:
    att, load, comp, sync = m["attention"], m["cognitive_load"], m["comprehension"], m["av_sync"]
    n = times.size
    base = np.array([_baseline(att, i) for i in range(n)])
    rules = {
        "attention_drop": ((base - att >= 12) & (att < 45)) | (att < 25),
        "overload_spike": (load >= 72) & (comp <= 55),
        "av_decouple": sync <= 30,
        "comprehension_dead_zone": comp <= 30,
    }
    min_len = {"attention_drop": 1, "overload_spike": 1, "av_decouple": 2, "comprehension_dead_zone": 2}
    lines = transcript_lines(words)
    events = []
    for etype, mask in rules.items():
        metric = EVENT_TYPES[etype]
        x = m[metric]
        for s, e in _runs(mask):
            if e - s + 1 < min_len[etype]:
                continue
            seg = x[s:e + 1]
            peak = s + int(np.argmax(seg) if etype == "overload_spike" else np.argmin(seg))
            value = float(x[peak])
            ref = float(base[s]) if etype == "attention_drop" else 50.0
            magnitude = abs(value - ref)
            severity = "high" if magnitude >= 30 else "medium" if magnitude >= 18 else "low"
            t0, t1 = float(times[s]), float(min(times[e] + config.OUTPUT_TR, times[-1] + config.OUTPUT_TR))
            events.append({
                "type": etype,
                "metric": metric,
                "start_s": round(t0, 2),
                "end_s": round(t1, 2),
                "peak_s": round(float(times[peak]), 2),
                "value": round(value, 1),
                "baseline": round(ref, 1),
                "severity": severity,
                "magnitude": round(magnitude, 1),
                "transcript_context": context_for(lines, t0, t1),
            })
    events.sort(key=lambda ev: -ev["magnitude"])
    events = sorted(events[:max_events], key=lambda ev: ev["start_s"])
    for k, ev in enumerate(events, 1):
        ev["id"] = f"{variant_id}-e{k}"
    return events


# --------------------------------------------------------------- summary/rank
def composite(m: dict[str, np.ndarray]) -> float:
    overload = np.clip(m["cognitive_load"] - 60, 0, None).mean()
    return float(0.35 * m["attention"].mean() + 0.25 * m["comprehension"].mean()
                 + 0.15 * m["emotional_salience"].mean() + 0.15 * m["av_sync"].mean() - 0.5 * overload)


def summarize(times: np.ndarray, m: dict[str, np.ndarray]) -> dict:
    hook = times < 6.0
    out = {k: round(float(v.mean()), 1) for k, v in m.items()}
    out["hook_score"] = round(float(m["attention"][hook].mean()), 1)
    out["neuro_score"] = round(composite(m), 1)
    return out


def rank_variants(summaries: dict[str, dict]) -> list[dict]:
    scores = {vid: s["neuro_score"] for vid, s in summaries.items()}
    mean = float(np.mean(list(scores.values())))
    order = sorted(scores, key=lambda v: (-scores[v], -summaries[v]["hook_score"]))
    return [{"id": vid, "rank": r, "neuro_score": scores[vid], "lift": round(scores[vid] - mean, 1),
             "hook_score": summaries[vid]["hook_score"]} for r, vid in enumerate(order, 1)]
