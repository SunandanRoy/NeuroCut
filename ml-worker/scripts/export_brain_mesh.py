"""Export the fsaverage5 cortical mesh + Yeo-7 labels for the web 3D brain.

Writes web/public/brain/fsaverage5.bin (little-endian):
    uint32 n_vertices, uint32 n_faces
    int16  pial[n_vertices*3]       (mm * 100)
    int16  inflated[n_vertices*3]   (mm * 100, hemispheres pulled apart)
    uint16 faces[n_faces*3]
    int8   sulc[n_vertices]         (sulcal depth, scaled to -127..127)
    uint8  network[n_vertices]      (0 = medial wall, 1..7 = order below)

Vertex order is lh then rh (10,242 each), the same order the engine uses.
Sources: fsaverage5 surfaces bundled with nilearn (BSD); Schaefer 2018
1000-parcel 7-network annotation from the CBIG repo (MIT).
Run once, offline from the Space:  python scripts/export_brain_mesh.py
Needs nibabel + nilearn installed (only for their bundled data files).
"""
from __future__ import annotations

import importlib.util
import io
import struct
import sys
import urllib.request
from pathlib import Path

import nibabel as nib
import numpy as np

NETWORKS = ["Visual", "SomMot", "DorsAttn", "SalVentAttn", "Limbic", "Cont", "Default"]
TOKENS = {"Vis": "Visual", "SomMot": "SomMot", "DorsAttn": "DorsAttn", "SalVentAttn": "SalVentAttn",
          "Limbic": "Limbic", "Cont": "Cont", "Default": "Default"}
CBIG = ("https://raw.githubusercontent.com/ThomasYeoLab/CBIG/master/stable_projects/brain_parcellation/"
        "Schaefer2018_LocalGlobal/Parcellations/FreeSurfer5.3/fsaverage5/label/{hemi}.Schaefer2018_1000Parcels_7Networks_order.annot")
OUT = Path(__file__).resolve().parents[2] / "web" / "public" / "brain" / "fsaverage5.bin"


def nilearn_data() -> Path:
    spec = importlib.util.find_spec("nilearn")
    if not spec or not spec.submodule_search_locations:
        sys.exit("nilearn is not installed")
    return Path(list(spec.submodule_search_locations)[0]) / "datasets" / "data" / "fsaverage5"


def gii(path: Path) -> list[np.ndarray]:
    return [d.data for d in nib.load(str(path)).darrays]


def labels(hemi: str) -> np.ndarray:
    with urllib.request.urlopen(CBIG.format(hemi=hemi), timeout=60) as r:
        raw = r.read()
    tmp = OUT.parent / f".{hemi}.annot"
    tmp.write_bytes(raw)
    try:
        lab, _, names = nib.freesurfer.read_annot(str(tmp))
    finally:
        tmp.unlink()
    lut = np.zeros(len(names), np.uint8)
    for i, n in enumerate(names):
        parts = n.decode().split("_")
        tok = parts[2] if len(parts) > 2 else ""
        lut[i] = NETWORKS.index(TOKENS[tok]) + 1 if tok in TOKENS else 0
    out = np.where(lab >= 0, lut[np.clip(lab, 0, None)], 0).astype(np.uint8)
    return out


def main() -> None:
    d = nilearn_data()
    OUT.parent.mkdir(parents=True, exist_ok=True)
    pial, infl, faces, sulc, nets = [], [], [], [], []
    offset = 0
    for side, hemi in (("left", "lh"), ("right", "rh")):
        p, f = gii(d / f"pial_{side}.gii.gz")
        q, _ = gii(d / f"infl_{side}.gii.gz")
        # Pull inflated hemispheres apart so they do not overlap.
        q = q.copy()
        q[:, 0] += (-2 - q[:, 0].max()) if side == "left" else (2 - q[:, 0].min())
        pial.append(p)
        infl.append(q)
        faces.append(f + offset)
        sulc.append(gii(d / f"sulc_{side}.gii.gz")[0])
        nets.append(labels(hemi))
        offset += len(p)
    pial_a, infl_a = np.vstack(pial), np.vstack(infl)
    center = pial_a.mean(0)
    pial_a, infl_a = pial_a - center, infl_a - infl_a.mean(0)
    faces_a, sulc_a, nets_a = np.vstack(faces), np.concatenate(sulc), np.concatenate(nets)
    s = np.clip(sulc_a / (np.abs(sulc_a).max() or 1) * 127, -127, 127).astype(np.int8)
    q16 = lambda a: np.clip(np.round(a * 100), -32767, 32767).astype("<i2")
    buf = io.BytesIO()
    buf.write(struct.pack("<II", len(pial_a), len(faces_a)))
    buf.write(q16(pial_a).tobytes())
    buf.write(q16(infl_a).tobytes())
    buf.write(faces_a.astype("<u2").tobytes())
    buf.write(s.tobytes())
    buf.write(nets_a.tobytes())
    OUT.write_bytes(buf.getvalue())
    counts = {NETWORKS[i - 1] if i else "medial": int((nets_a == i).sum()) for i in range(8)}
    print(f"wrote {OUT} ({OUT.stat().st_size / 1024:.0f} KB) vertices={len(pial_a)} faces={len(faces_a)} {counts}")


if __name__ == "__main__":
    main()
