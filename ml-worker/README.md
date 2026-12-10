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
| `NEUROCUT_ENCODER` | `tiny-tribe` | `tiny-tribe` (CPU neural), `heuristic` (CPU features), `mock` |
| `MOCK_INFERENCE` | `false` | Force synthetic output |
| `NEUROCUT_TORCH_THREADS` | `2` | `torch.set_num_threads` (cpu-basic has 2 vCPU) |
| `NEUROCUT_TINY_TRIBE_REPO` | `OnePunchMonk101010/tribev2-distilled` | Weights repo |
| `NEUROCUT_TINY_TRIBE_CKPT` | `checkpoints/best-epoch=052-val/pearson_r=0.7278.ckpt` | Checkpoint file |
| `NEUROCUT_TINY_TRIBE_CODE_URL` | raw GitHub `tiny_tribe/v3_model.py` | Model code (pin to a commit for reproducibility) |
| `NEUROCUT_TINY_TRIBE_LAG_S` | `0` | Extra hemodynamic shift to remove |
| `NEUROCUT_RETRY_LOAD_S` | `600` | Wait before retrying a failed model load |

Hardware: free **CPU basic**. If the neural model can't load, every request is scored by the
feature-based `heuristic` engine and flagged `engine.degraded`.
