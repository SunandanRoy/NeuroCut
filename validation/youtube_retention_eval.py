"""Offline validation on Kaggle (free T4, 30 h/week) — never on HF ZeroGPU.

Question: do NeuroCut's predicted Attention dips line up with real viewer
drop-off?

Ground truth (per video, pick what you have):
  1. YouTube Studio "Audience retention" CSV export (YOUR OWN channel). Best.
     Columns expected: "Video position (%)", "Absolute audience retention (%)".
  2. Public "Most replayed" heatmap that yt-dlp returns in `info["heatmap"]`.
     Weak proxy (replays, not drop-off), but available for any popular video.
  NOTE: yt-dlp cannot fetch true retention curves; that data is private to the
  channel owner.

Kaggle usage:
  !pip install -q yt-dlp faster-whisper nibabel nilearn edge-tts
  !git clone https://github.com/<you>/neurocut && cd neurocut
  !NEUROCUT_ENCODER=heuristic python validation/youtube_retention_eval.py manifest.csv --out results.csv

manifest.csv columns: url,retention_csv   (retention_csv may be blank)
Only analyse videos you own or have the right to process.
"""
from __future__ import annotations

import argparse
import csv
import json
import os
import subprocess
import sys
import tempfile

import numpy as np

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, os.path.join(ROOT, "ml-worker"))


def rankdata(x: np.ndarray) -> np.ndarray:
    order = np.argsort(x, kind="mergesort")
    ranks = np.empty(len(x))
    ranks[order] = np.arange(len(x))
    return ranks


def spearman(a: np.ndarray, b: np.ndarray) -> float:
    if len(a) < 4 or np.std(a) == 0 or np.std(b) == 0:
        return float("nan")
    return float(np.corrcoef(rankdata(a), rankdata(b))[0, 1])


def circular_shift_p(a: np.ndarray, b: np.ndarray, observed: float, n: int = 500, seed: int = 0) -> float:
    """Null that preserves autocorrelation: correlate against circular shifts."""
    rng = np.random.default_rng(seed)
    if np.isnan(observed) or len(a) < 6:
        return float("nan")
    null = [spearman(a, np.roll(b, int(rng.integers(2, len(b) - 2)))) for _ in range(n)]
    return float((np.sum(np.abs(null) >= abs(observed)) + 1) / (n + 1))


def download(url: str, out_dir: str, max_s: int) -> tuple[str, dict]:
    info_path = os.path.join(out_dir, "info.json")
    vid = os.path.join(out_dir, "video.mp4")
    subprocess.run(["yt-dlp", "-f", "b[height<=480]/bv*[height<=480]+ba/b", "--download-sections", f"*0-{max_s}",
                    "--force-keyframes-at-cuts", "-o", vid, "--write-info-json", "--no-playlist", url],
                   check=True, capture_output=True)
    for f in os.listdir(out_dir):
        if f.endswith(".info.json"):
            os.replace(os.path.join(out_dir, f), info_path)
    with open(info_path) as fh:
        return vid, json.load(fh)


def studio_retention(path: str, full_duration: float, grid: np.ndarray) -> np.ndarray:
    pos, ret = [], []
    with open(path, newline="", encoding="utf-8-sig") as fh:
        for row in csv.DictReader(fh):
            pos.append(float(row["Video position (%)"]) / 100 * full_duration)
            ret.append(float(row["Absolute audience retention (%)"]))
    return np.interp(grid, pos, ret)


def heatmap_curve(info: dict, grid: np.ndarray) -> np.ndarray | None:
    hm = info.get("heatmap")
    if not hm:
        return None
    t = [(h["start_time"] + h["end_time"]) / 2 for h in hm]
    return np.interp(grid, t, [h["value"] for h in hm])


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("manifest")
    ap.add_argument("--out", default="results.csv")
    ap.add_argument("--max-seconds", type=int, default=90)
    args = ap.parse_args()

    import pipeline  # noqa: E402  (after sys.path tweak)

    rows = []
    with open(args.manifest, newline="") as fh:
        manifest = list(csv.DictReader(fh))
    for item in manifest:
        url = item["url"].strip()
        with tempfile.TemporaryDirectory() as d:
            try:
                path, info = download(url, d, args.max_seconds)
                res = pipeline.analyze_paths([path], None, "single")
            except Exception as exc:  # noqa: BLE001
                print(f"[skip] {url}: {exc}")
                continue
        v = res["variants"][0]
        grid = np.array(v["times"])
        att = np.array(v["metrics"]["attention"])
        row = {"url": url, "engine": res["engine"]["name"], "n": len(grid)}
        if item.get("retention_csv"):
            ret = studio_retention(item["retention_csv"], float(info.get("duration", v["duration_s"])), grid)
            # Drop-off rate: high predicted attention should mean a flatter curve (slope near 0).
            slope = np.gradient(ret, grid)
            rho = spearman(att, slope)
            row.update(retention_rho=round(rho, 3), retention_p=round(circular_shift_p(att, slope, rho), 4))
        hm = heatmap_curve(info, grid)
        if hm is not None:
            rho = spearman(att, hm)
            row.update(heatmap_rho=round(rho, 3), heatmap_p=round(circular_shift_p(att, hm, rho), 4))
        print(row)
        rows.append(row)

    if rows:
        keys = sorted({k for r in rows for k in r})
        with open(args.out, "w", newline="") as fh:
            w = csv.DictWriter(fh, fieldnames=keys)
            w.writeheader()
            w.writerows(rows)
        for metric in ("retention_rho", "heatmap_rho"):
            vals = [r[metric] for r in rows if metric in r and not np.isnan(r[metric])]
            if vals:
                print(f"{metric}: mean {np.mean(vals):.3f} over {len(vals)} videos")


if __name__ == "__main__":
    main()
