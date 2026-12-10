# CLAUDE.md — NeuroCut operational rules

Full spec: `PRD.md`. These rules win over convenience.

## Sandbox (Claude Code on the Web, CPU-only)
- NEVER download Hugging Face model weights or run real model inference here.
- ALWAYS run Python tests with mock inference:
  `cd ml-worker && MOCK_INFERENCE=true python -m pytest -q tests` (must stay < 10 s).
- Keep a session scoped to ONE folder (`ml-worker/` or `web/`) unless the change is a cross-cutting contract.
- Web checks: `cd web && npm run typecheck && npm test && npm run build`.

## ML worker (`ml-worker/`, Hugging Face Space, ZeroGPU)
- All model access goes through `models/encoder_adapter.py` (and `models/tiny_tribe_runtime.py`,
  which only the adapter imports). Never import a model elsewhere.
- Raw parcels/vertices never leave `models/atlas_mapper.py`; downstream sees only the 5 metrics.
- Segment input into ≤ 20 s windows; output on a 2.0 s grid; remove `hemodynamic_lag_s`.
- Exactly ONE `@spaces.GPU(duration=30)` function (`_gpu_infer` in `app.py`). Quota is charged
  for the declared duration even when a run fails: never raise it casually, never `xlarge`.
- Only network forward passes (`infer_batch`) go inside the GPU function. ffmpeg, whisper
  transcription, processors/mel, edge-tts all run in `prepare_batch()` BEFORE the GPU call.
- Never request a GPU if the model is not loaded (`prepare_batch` raises first).
- A tournament (2–3 cuts) = ONE GPU call. Never loop GPU calls per video.
- Never pin `spaces` in requirements.txt (the Space installs its own version); keep torch ≤ 2.13.
- Default engine `tiny-tribe` (Tiny-TRIBE v3). Weights load on CPU in a background warm-up
  thread at start; never inside the GPU window or on page load. CPU parts use `torch.set_num_threads(2)`. Tiny-TRIBE clips are 5 s / 5 steps, text features are zeros,
  features round-trip through float16: keep this identical to the model's training code.
- Load checkpoints with `load_checkpoint()` (restricted unpickler). Never `weights_only=False` with plain pickle.
- Any engine failure (load error, quota, timeout) must fall back via `pipeline.run_with_fallback`
  to `heuristic` with `engine.degraded = true`; the fallback never touches the GPU. User errors (MediaError/ScriptError) are never masked.
- Preprocess to 480p, 15 fps, 16 kHz mono, ≤ 90 s before encoding.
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
- `tiny-tribe` has no LICENSE file and is distilled from TRIBE v2: treat as non-commercial
  until the author grants a licence.
- Do not enable any paid plan or monetisation path on a non-commercial engine.
- Do not claim MIRAGE is Apache-2.0 until the model card confirms it.

## Product language
- Never show raw neuroscience jargon to users in Fixer cards.
- Always disclose when the engine is not neural (`engine.is_neural = false`).
- Scores are predictions of average responses, not real-viewer measurements.

## Git
- Work on feature branches; CI (`.github/workflows/ci.yml`) must pass.
- Pushing `ml-worker/**` to `main` auto-deploys the Space (needs `HF_TOKEN` secret + `HF_SPACE` var).
