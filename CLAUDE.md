# CLAUDE.md — NeuroCut operational rules

Full spec: `PRD.md`. These rules win over convenience.

## Sandbox (Claude Code on the Web, CPU-only)
- NEVER download Hugging Face model weights or run GPU inference here.
- ALWAYS run Python tests with mock inference:
  `cd ml-worker && MOCK_INFERENCE=true python -m pytest -q tests` (must stay < 10 s).
- Keep a session scoped to ONE folder (`ml-worker/` or `web/`) unless the change is a cross-cutting contract.
- Web checks: `cd web && npm run typecheck && npm test && npm run build`.

## ML worker (`ml-worker/`, Hugging Face Space, ZeroGPU)
- All model access goes through `models/encoder_adapter.py`. Never import a model elsewhere.
- Raw parcels/vertices never leave `models/atlas_mapper.py`; downstream sees only the 5 metrics.
- Segment input into ≤ 20 s windows; output on a 2.0 s grid; remove `hemodynamic_lag_s`.
- `@spaces.GPU(duration=45)` on exactly one function (`_gpu_encode_batch`). Never `xlarge`.
  Never call GPU code at import or page load.
- CPU work (ffmpeg, whisper, edge-tts, Pillow) stays OUTSIDE the GPU function.
- A tournament (2–3 cuts) = ONE GPU call. Do not loop GPU calls per video.
- Preprocess to 480p, 15 fps, 16 kHz mono, ≤ 90 s before encoding.
- Quota errors must fall back to the `heuristic` engine with `engine.degraded = true`.
- `pipeline.py` must not import gradio (tests import it).
- If you change the result JSON, bump `SCHEMA_VERSION`, update `web/lib/types.ts`,
  and regenerate demo data: `cd ml-worker && python scripts/export_samples.py`.

## Web (`web/`, Vercel Hobby)
- NEVER send video bytes through Vercel routes. Browser → HF Space via `lib/hfClient.ts`.
- `/api/diagnose` receives only flagged events + ≤ 3 transcript lines; reject > 50 KB.
- LLM order: Gemini → Groq (on 429/5xx) → `ruleBasedCards`. Never remove the rules fallback.
- Secrets (`GEMINI_API_KEY`, `GROQ_API_KEY`) are server-only; never `NEXT_PUBLIC_`.
- Demo Mode must work with no Space, no keys and no network.
- Charts: fixed categorical slots (`--series-1..5` in `globals.css`); colour follows the
  entity, never its rank. Status colours (red/amber/grey) always carry icon + label.

## Licensing
- `tribe-v2` is CC-BY-NC-4.0: non-commercial only.
- Do not enable any paid plan or monetisation path on a non-commercial engine.
- Do not claim MIRAGE is Apache-2.0 until the model card confirms it.

## Product language
- Never show raw neuroscience jargon to users in Fixer cards.
- Always disclose when the engine is not neural (`engine.is_neural = false`).
- Scores are predictions of average responses, not real-viewer measurements.

## Git
- Work on feature branches; CI (`.github/workflows/ci.yml`) must pass.
- Pushing `ml-worker/**` to `main` auto-deploys the Space (needs `HF_TOKEN` secret + `HF_SPACE` var).
