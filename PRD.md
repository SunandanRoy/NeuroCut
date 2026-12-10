# NeuroCut — Master Product Requirements & Execution Document (`PRD.md`)
**Version:** 1.3 (v1.0 + build-time revisions, see §0)
**Target Builder:** Claude Code on the Web (`claude.ai/code` — Claude Pro, CPU-only cloud VM via GitHub PRs)
**Operating Cost Target:** $0.00/month across build, hosting, GPU inference, and LLM co-pilot services

---

## 0. Revision Log (v1.0 → v1.1)

Changes made while building v1.0. Each one fixes a factual problem or removes a single point of failure.

| # | v1.0 said | v1.1 does | Why |
|---|---|---|---|
| R1 | `OnePunchMonk/tiny-tribe` is the free engine | Default free engine is a **CPU `HeuristicEncoder`** (stimulus features → pseudo Yeo-7 networks). `tiny-tribe` stays a stub until its repo is located. **`tribe-v2`** (Meta TRIBE v2) is the first real neural engine on ZeroGPU. | `tiny-tribe` could not be found on Hugging Face. ZeroGPU's ~3–5 calls/day can't serve real users alone, so the product needs an engine that costs 0 GPU. |
| R2 | `epfl-neuroai/mirage-md`, Apache 2.0 | `epfl-neuroai/mirage` (adapter `MirageAdapter`). Licence marked **unverified**. | The published checkpoint is `epfl-neuroai/mirage`. Its paper is CC-BY-NC-SA-4.0. Check the model licence before charging money. |
| R3 | TRIBE-family use for $0 MVP | TRIBE v2 is **CC-BY-NC-4.0** → free/non-commercial demo only. | Licence hygiene before monetisation. |
| R4 | Engine fails if GPU quota is exhausted | Automatic fallback to the CPU engine, with `engine.degraded=true` shown in a banner. | ZeroGPU quota is tiny. |
| R5 | `moviepy` for previs | Pillow frames + **ffmpeg concat demuxer**. | moviepy 2.x broke the 1.x API; ffmpeg is already required. |
| R6 | Raw model output → curves | Explicit **hemodynamic-lag correction** (`hemodynamic_lag_s`, default 5 s for fMRI encoders). | fMRI predictions trail the stimulus by ~5 s; without this, every flagged timestamp is late. |
| R7 | Relative lift for tournaments | All cuts in a tournament are normalised against **one pooled robust baseline** (median/MAD). | Makes "relative lift" a precise, testable definition. |
| R8 | LLM with Groq fallback | Gemini → Groq (on 429/5xx) → **deterministic rule-based cards**. | The Fixer works with zero API keys and when both free tiers are rate limited. |
| R9 | `yt-dlp` retention | yt-dlp returns only the public **"Most replayed" heatmap**. True retention comes from the creator's **YouTube Studio CSV export**. The script supports both. | yt-dlp cannot access audience-retention curves. |
| R10 | Gradio video components | API inputs are `gr.File` (filepath). | Simpler, stable payloads for `@gradio/client` `handle_file()`. |
| R11 | `@spaces.GPU(duration=45)` | **`@spaces.GPU(duration=30)`** on one function (`_gpu_infer`) holding only network forward passes. All CPU work runs first; no GPU is requested if the model isn't loaded. (v1.2 briefly removed the GPU; v1.3 restored it.) | ZeroGPU charges quota for the *declared* duration, failed runs included: 30 s doubles the runs per daily budget vs the 60 s default. |
| R12 | `tiny-tribe` stub | **`tiny-tribe` implemented as the default engine**: `OnePunchMonk101010/tribev2-distilled` (code: `OnePunchMonk/tiny-tribe` `v3_model.py`), Whisper-tiny + MobileViT-S features, 5 s clips → 5 steps, zero text features. Any load or inference failure → `heuristic`. | Owner supplied the repo. |
| R13 | Hard parcel → network labels | Tiny-TRIBE's 400 outputs are means of 51 *consecutive* fsaverage5 vertices (training placeholder, not an atlas). Mapped to Yeo-7 by **soft membership**: share of each chunk's vertices per network. | Faithful to how the model was trained. |
| R14 | `torch.load` | Checkpoints load through a **restricted unpickler** (tensors + whitelisted types; everything else becomes an inert stub). | Third-party Lightning checkpoints are pickles; never execute foreign code. |

---

## 1. Product Vision & Core Value Proposition
**NeuroCut** is an *in-silico* cognitive pre-testing and video optimization SaaS for video creators, EdTech producers, and creative agencies. Instead of guessing whether a script or rough cut will hold viewer attention—or spending $15k+ on focus groups—users test scripts and multi-cut video variants against a simulated human brain encoding pipeline and receive timestamped **cognitive network trajectories** paired with **AI-generated cut and script fixes**.

### Why Existing Tools Fall Short
* **Traditional AI Creative Testers** (e.g., visual saliency tools) only predict 2D eye-fixation heatmaps on static frames; they ignore audio-visual synchrony, narrative comprehension over time, and cognitive overload.
* **Raw Neuro-Encoding Models** output 1,000–20,000 cortical parcel/vertex activations that non-scientists cannot interpret, and single-video raw activation scores have noisy baselines.
* **NeuroCut's Solution:** Combine **relative multi-cut A/B comparisons**, **pre-shoot script-to-storyboard simulation**, **Yeo 7-Network functional cognitive curves**, and **closed-loop LLM editing directives** into one unified workflow—built with **zero new model pretraining**.

---

## 2. The 3-in-1 Unified Creator Workflow
1. **Stage 1 — Pre-Shoot Script & Storyboard Simulator:** paste a script (≤250 words) → `edge-tts` scratch voiceover (with exact word timings) + Pillow keyword storyboard → encoder → dead zones flagged.
2. **Stage 2 — Multi-Cut "A/B Edit Tournament":** upload 2–3 cuts → one batched inference call → overlaid curves across the 5 Cognitive Metrics → ranked by relative lift against a pooled baseline.
3. **Stage 3 — Closed-Loop "Neuro-Prompted" Edit Fixer:** anomaly detector flags timestamps → only those events + 3 transcript lines go to the LLM → plain-English cards with cut instructions and duration-matched rewrites.

---

## 3. Model Strategy & Licensing Guardrails (Zero Pretraining)
* **Strict Rule:** Do **not** collect training data or pretrain neural weights. Build only on frozen open-weight encoders + deterministic atlas math.
* **Engines** (all behind `ml-worker/models/encoder_adapter.py`; switch with `NEUROCUT_ENCODER`):

| Engine | Status | Hardware | Licence | Use |
|---|---|---|---|---|
| `tiny-tribe` | ✅ implemented (**default**), verify on first Space boot | ZeroGPU (CPU elsewhere) | none published → treat as non-commercial | Production free tier |
| `heuristic` | ✅ implemented | CPU | in-house | Automatic fallback, demo data |
| `mock` | ✅ implemented | none | — | Tests / CI / sandbox (`MOCK_INFERENCE=true`) |
| `tribe-v2` | adapter written, unverified | GPU (too heavy for CPU) | CC-BY-NC-4.0 | Future GPU backend |
| `mirage` | ⛔ stub | 60–80 GB paid GPU | **verify** | Commercial upgrade path, if licence allows |

* **Constraints enforced in code:** ≤20 s segments with no cross-chunk memory; output resampled to a 2.0 s grid; hemodynamic lag removed; raw parcels never leave `atlas_mapper.py`.

---

## 4. Free-Tier Architecture, Sandbox Routing & Quota Management

| Layer | Provider & free limit | Rules enforced |
|---|---|---|
| Code & PR builder | Claude Code on the Web | Never download multi-GB weights or run GPU inference in the sandbox. `MOCK_INFERENCE=true` for pytest. One folder per session. |
| ML worker (`/ml-worker`) | HF Spaces ZeroGPU (quota charged per declared duration, failures included) | One `@spaces.GPU(duration=30)` function with forward passes only. Weights load on CPU at start-up (background thread). ffmpeg/whisper/processors/edge-tts run before the GPU call. Tournament = one GPU call. Load error / quota / timeout → `heuristic` CPU engine with `degraded=true`. |
| Web + API (`/web`) | Vercel Hobby | Videos never touch Vercel: browser → HF Space via `@gradio/client`. `/api/diagnose` rejects bodies > 50 KB. |
| LLM co-pilot | Gemini free tier → Groq free tier → rules | Only flagged events + 3-line context (~500 tokens). |
| Validation | Kaggle T4 | `validation/youtube_retention_eval.py`, run manually. |

---

## 5. Repository Blueprint (as built)

```text
neurocut/
├── CLAUDE.md                        # Lean operational rules (§9)
├── PRD.md
├── README.md                        # Setup & deploy guide
├── .github/workflows/
│   ├── ci.yml                       # pytest (mock) + web typecheck/test/build on every PR
│   └── sync-hf-space.yml            # test, then upload /ml-worker to the HF Space on push to main
├── ml-worker/                       # HF Space (Gradio + ZeroGPU)
│   ├── README.md                    # HF Space front-matter (sdk, python version)
│   ├── app.py                       # Gradio UI + API: analyze_single, analyze_tournament, simulate_script, engine_info
│   ├── pipeline.py                  # Orchestration (no Gradio import) — shared by app, tests, scripts
│   ├── config.py                    # All env knobs
│   ├── requirements.txt / packages.txt (ffmpeg)
│   ├── models/encoder_adapter.py    # TinyTribe (default) | Heuristic | Mock | TribeV2 | Mirage
│   ├── models/tiny_tribe_runtime.py # Tiny-TRIBE: safe ckpt load, CPU prepare() / GPU infer()
│   ├── models/atlas_mapper.py       # Yeo-7 aggregation, lag, resampling, 5 metrics, anomalies, ranking
│   ├── media/preprocessor.py        # ffmpeg 480p/15fps/16k mono/≤90 s
│   ├── media/transcriber.py         # faster-whisper tiny, CPU int8, word timestamps
│   ├── media/script_previs.py       # edge-tts + Pillow + ffmpeg storyboard MP4
│   ├── media/features.py            # stimulus features for the heuristic engine
│   ├── scripts/export_samples.py    # regenerates web/lib/sampleData.json
│   └── tests/                       # <10 s CPU suite
├── web/                             # Vercel (Next.js App Router + Tailwind v4 + Recharts)
│   ├── app/page.tsx                 # 3 stages + Demo Mode toggle + engine/quota banner
│   ├── app/api/diagnose/route.ts    # Gemini → Groq → rules
│   ├── components/{TimelinePlayer,MetricChart,TournamentView,ScriptPrevisTab,FixerPanel}.tsx
│   └── lib/{hfClient,diagnose,types,sampleData}.ts (+ diagnose.test.ts)
└── validation/youtube_retention_eval.py
```

---

## 6. The 5 Cognitive Metrics (Yeo-7 → creator language)

Pipeline: encoder output → mean per Yeo-7 network (Schaefer-1000/7-net labels for parcels, CBIG fsaverage5 annotation for vertices) → lag-corrected → 2.0 s grid → robust z-score (pooled across all variants in the request) → `score = 100 / (1 + e^(−z/1.2))`.

| Metric | Formula (z-scored networks) | Plain-English meaning |
|---|---|---|
| **Attention** | 0.6·DorsAttn + 0.4·SalVentAttn | Are viewers locked in or drifting? |
| **Comprehension** | Default − 0.25·max(Cont − 1, 0) | Is the story/message being integrated? |
| **Cognitive Load** | Cont − 0.3·Default | How hard viewers must work; spikes = overload |
| **Emotional Salience** | 0.6·Limbic + 0.4·SalVentAttn | Arousal / emotional pull |
| **A/V Synchrony** | 50 + 50·r, where r = rolling 6 s Pearson(Visual, SomMot) | Do picture and sound reinforce each other? (auditory cortex sits in SomMot in Yeo-7) |

Summary scores: per-metric mean, **Hook** = mean Attention over the first 6 s, **NeuroScore** = 0.35·Att + 0.25·Comp + 0.15·Emo + 0.15·Sync − 0.5·mean(max(Load−60,0)). **Lift** = NeuroScore − mean NeuroScore of the tournament.

## 7. Anomaly Detection (Fixer triggers)

| Event | Rule (2 s grid) | Min length |
|---|---|---|
| `attention_drop` | (baseline − Att ≥ 12 and Att < 45) or Att < 25; baseline = median of previous 10 s | 1 sample |
| `overload_spike` | Load ≥ 72 and Comp ≤ 55 | 1 |
| `av_decouple` | Sync ≤ 30 | 2 |
| `comprehension_dead_zone` | Comp ≤ 30 | 2 |

Severity: |value − reference| ≥ 30 high, ≥ 18 medium, else low. Max 6 events per variant (largest first), each carrying ≤3 transcript lines.

## 8. API Contracts

**HF Space** (`@gradio/client`): `/analyze_single {video}`, `/analyze_tournament {video_a, video_b, video_c?, labels}`, `/simulate_script {script, voice}` → `[result, previs_video]`, `/engine_info` (CPU only).
**Result JSON** (`schema_version 1.0`): see `web/lib/types.ts` (`AnalysisResult`). Mirrors `ml-worker/pipeline.py`.
**`POST /api/diagnose`**: `DiagnoseRequest {mode, variant_label, duration_s, words_per_second, events[≤6]}` (<50 KB) → `{provider: gemini|groq|rules, cards: FixCard[]}`. Rewrites target `round(window_s × words_per_second)` words.

## 9. Operational Rules for Claude Code
See `CLAUDE.md` (kept under 150 lines).

## 10. Roadmap
1. Deploy Space (ZeroGPU) + Vercel; confirm Tiny-TRIBE loads and measure real GPU time per call (keep it well under 30 s).
2. Ask the Tiny-TRIBE author for a licence and the released run's config (clip length, n_vertices).
3. Run Kaggle validation on ≥20 owned videos with Studio retention CSVs; recalibrate §6 weights and §7 thresholds against the results.
4. Licence review → paid-GPU `mirage` (or another commercially licensed encoder) before monetisation.
5. Accounts/billing, team workspaces, shareable reports.
