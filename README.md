# NeuroCut

Pre-test video scripts and cuts against a simulated viewer, compare up to 3 cuts, and get timestamped AI edit fixes. $0/month stack: Hugging Face Spaces + Vercel Hobby + Gemini/Groq free tiers.

Spec: [`PRD.md`](PRD.md) · Rules for Claude Code: [`CLAUDE.md`](CLAUDE.md)

## Run locally

```bash
# ML worker (needs ffmpeg)
cd ml-worker
pip install gradio numpy pillow edge-tts faster-whisper
MOCK_INFERENCE=true python -m pytest -q tests
python app.py                     # http://localhost:7860 (heuristic CPU engine)

# Web
cd web
cp .env.example .env.local        # leave NEXT_PUBLIC_HF_SPACE empty for Demo Mode
npm install && npm run dev        # http://localhost:3000
```

For a local end-to-end run, set `NEXT_PUBLIC_HF_SPACE=http://localhost:7860`.

## Deploy (all free tiers)

1. **Hugging Face Space**: create a Gradio Space (e.g. `you/neurocut-worker`) with **ZeroGPU** hardware. Tiny-TRIBE's forward passes run in one 30 s GPU call per request; if the model can't load or GPU quota runs out, the feature-based CPU engine takes over.
2. **GitHub**: add repo secret `HF_TOKEN` (write token) and repo variable `HF_SPACE`. Pushes to `main` that touch `ml-worker/` deploy automatically.
3. **Vercel**: import the repo with root directory `web/`. Set `NEXT_PUBLIC_HF_SPACE`, and optionally `GEMINI_API_KEY` / `GROQ_API_KEY`.
4. **Engine** (optional): `NEUROCUT_ENCODER=tiny-tribe` (default) or `heuristic`. See `ml-worker/README.md` for all variables.

## Regenerate demo data

```bash
cd ml-worker && python scripts/export_samples.py
```
