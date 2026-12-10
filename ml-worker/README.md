---
title: NeuroCut ML Worker
emoji: 🧠
colorFrom: indigo
colorTo: pink
sdk: gradio
sdk_version: 6.33.0
python_version: "3.11"
app_file: app.py
pinned: false
license: mit
short_description: Cognitive pre-testing backend for NeuroCut
---

# NeuroCut ML worker

Inference backend for NeuroCut. See the repository `PRD.md` for the full spec.

Environment variables (Space → Settings → Variables):

| Variable | Default | Meaning |
|---|---|---|
| `NEUROCUT_ENCODER` | `heuristic` | `heuristic` (CPU, free), `tribe-v2` (ZeroGPU, non-commercial), `mock` |
| `MOCK_INFERENCE` | `false` | Force synthetic output |
| `NEUROCUT_GPU_DURATION_S` | `45` | ZeroGPU window per call |
