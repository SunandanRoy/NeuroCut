"""Regenerate web/lib/sampleData.json for the $0 Demo Mode.

Builds offline storyboard previs videos for a few scripts, scores them with
the CPU heuristic engine (no GPU, no network) and writes the JSON the web app
ships with. Run:  python scripts/export_samples.py
"""
import json
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
os.environ.setdefault("MOCK_INFERENCE", "false")

import config  # noqa: E402

config.MOCK_INFERENCE = True  # offline TTS fallback ...
from media.script_previs import build_previs  # noqa: E402
from models.encoder_adapter import HeuristicEncoder, MediaInput  # noqa: E402
import pipeline  # noqa: E402

BODY = (
    " Most people think photosynthesis happens in leaves. That's only half the story."
    " Chloroplasts capture light, split water, and store energy as sugar using a complex cascade of"
    " photophosphorylation, electron transport chains, NADPH regeneration and ATP synthase rotation"
    " across thylakoid membrane gradients. So next time you see a tree, remember: it is a solar"
    " factory running on air."
)
HOOKS = {
    "Question hook": "Why do trees never run out of food?",
    "Stat hook": "Every year, plants capture six times more energy than all of humanity uses.",
    "Slow intro": "Hello everyone and welcome back to the channel, today we are going to talk about plants.",
}
SCRIPT = (
    "Your morning coffee has a secret. Caffeine does not give you energy. It blocks adenosine,"
    " the molecule that makes you feel tired, by binding competitively to A1 and A2A receptors in"
    " basal forebrain cholinergic neurons, modulating dopaminergic signalling and cyclic AMP cascades."
    " That's why the crash hits when it wears off. Want the fix? Wait ninety minutes after waking up."
)


DEMO_JARGON = {"photophosphorylation", "nadph", "thylakoid", "cholinergic", "dopaminergic", "a2a"}


def media_from(script, vid, label):
    pv = build_previs(script)
    # Illustrative only: the offline voice has no recogniser, so dense jargon
    # gets a low confidence, standing in for what Whisper reports on such words.
    for w in pv.words:
        w.p = 0.32 if w.text.strip(",.;:").lower() in DEMO_JARGON else 0.97
    return MediaInput(vid, pv.duration_s, pv.video_path, pv.audio_path, pv.words, label, f"demo:{vid}:{label}",
                      language={"code": "en", "p": 0.99})


def main():
    enc = HeuristicEncoder()
    single = pipeline.analyze([media_from(HOOKS["Question hook"] + BODY, "A", "Photosynthesis explainer")],
                              enc, "single")
    medias = [media_from(h + BODY, "ABC"[i], k) for i, (k, h) in enumerate(HOOKS.items())]
    tournament = pipeline.analyze(medias, enc, "tournament")
    script = pipeline.analyze([media_from(SCRIPT, "A", "Script draft")], enc, "script",
                              metas=[{"tts_engine": "offline-estimate", "script": SCRIPT}])
    for r in (single, tournament, script):
        r["engine"]["note"] = ("Pre-computed demo data (CPU heuristic engine, offline voice; "
                              "hard-to-catch word flags are illustrative).")
    out = os.path.join(os.path.dirname(__file__), "../../web/lib/sampleData.json")
    with open(out, "w") as f:
        json.dump({"single": single, "tournament": tournament, "script": script}, f, separators=(",", ":"))
    for name, r in (("single", single), ("tournament", tournament), ("script", script)):
        print(name, [(v["label"], v["summary"]["neuro_score"], len(v["flagged_events"])) for v in r["variants"]],
              r.get("winner"))


if __name__ == "__main__":
    main()
