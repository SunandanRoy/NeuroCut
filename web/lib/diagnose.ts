// Pure helpers for the Stage-3 Edit Fixer. Shared by the browser (payload
// building) and /api/diagnose (prompting, parsing, rule-based fallback).
import type {
  AnalysisResult,
  DiagnoseRequest,
  FixCard,
  FlaggedEvent,
  Variant,
} from "./types";

export const MAX_BODY_BYTES = 50_000;
export const MAX_EVENTS = 6;
const DEFAULT_WPS = 2.5;

export function wordsPerSecond(v: Variant): number {
  const t = v.transcript;
  if (t.length < 5) return DEFAULT_WPS;
  const span = t[t.length - 1].end - t[0].start;
  return span > 0 ? Math.round((t.length / span) * 100) / 100 : DEFAULT_WPS;
}

export function buildDiagnoseRequest(result: AnalysisResult, v: Variant): DiagnoseRequest {
  return {
    mode: result.mode,
    variant_label: v.label,
    duration_s: v.duration_s,
    words_per_second: wordsPerSecond(v),
    // Only flagged events + their 3-line context: never full transcripts or curves.
    events: v.flagged_events.slice(0, MAX_EVENTS).map((e) => ({
      ...e,
      transcript_context: e.transcript_context.slice(0, 3).map((l) => l.slice(0, 160)),
    })),
  };
}

export function targetWords(e: FlaggedEvent, wps: number): number {
  return Math.max(4, Math.round((e.end_s - e.start_s) * wps));
}

const isNum = (x: unknown): x is number => typeof x === "number" && Number.isFinite(x);
const isStr = (x: unknown): x is string => typeof x === "string";

export function validateRequest(body: unknown): DiagnoseRequest {
  const b = body as Partial<DiagnoseRequest>;
  if (!b || typeof b !== "object") throw new Error("Body must be a JSON object.");
  if (!["single", "tournament", "script"].includes(b.mode as string)) throw new Error("Invalid mode.");
  if (!isStr(b.variant_label) || !isNum(b.duration_s) || !isNum(b.words_per_second))
    throw new Error("Missing variant_label/duration_s/words_per_second.");
  if (!Array.isArray(b.events) || b.events.length === 0) throw new Error("No events to diagnose.");
  if (b.events.length > MAX_EVENTS) throw new Error(`At most ${MAX_EVENTS} events.`);
  for (const e of b.events) {
    if (!isStr(e.id) || !isStr(e.type) || !isNum(e.start_s) || !isNum(e.end_s) || !Array.isArray(e.transcript_context))
      throw new Error("Malformed event.");
  }
  return b as DiagnoseRequest;
}

const EVENT_MEANING: Record<FlaggedEvent["type"], string> = {
  attention_drop: "predicted attention falls sharply below the preceding baseline (viewers likely to drift or swipe)",
  overload_spike: "predicted cognitive load spikes while comprehension is weak (too much information at once)",
  av_decouple: "predicted audio-visual synchrony collapses (picture and sound stop reinforcing each other)",
  comprehension_dead_zone: "predicted narrative comprehension stays very low (the message is not landing)",
};

export function buildPrompt(req: DiagnoseRequest): string {
  const events = req.events.map((e) => ({
    event_id: e.id,
    type: e.type,
    meaning: EVENT_MEANING[e.type],
    window: `${e.start_s.toFixed(1)}s-${e.end_s.toFixed(1)}s`,
    severity: e.severity,
    score: `${e.value} (baseline ${e.baseline}) on a 0-100 scale`,
    transcript: e.transcript_context,
    target_words: targetWords(e, req.words_per_second),
  }));
  const stage =
    req.mode === "script"
      ? "This is a PRE-SHOOT script rendered as a scratch voiceover + keyword storyboard; favour script and planned-visual fixes."
      : "This is an edited video cut; favour concrete editing fixes (trim, B-roll, cut timing, on-screen text, music, pacing).";
  return [
    "You are NeuroCut's senior video editor and script doctor.",
    stage,
    `Video: "${req.variant_label}", ${req.duration_s.toFixed(0)}s, speaker pace ${req.words_per_second} words/s.`,
    "For EACH flagged event below, write one diagnostic card.",
    "Rules: plain English, no neuroscience jargon, no mention of brain networks or scores.",
    "cut_instruction: one or two specific, actionable visual/edit instructions referencing the timestamp.",
    "script_rewrite: a replacement for the transcript lines in that window with EXACTLY target_words words (±2) so it fits the same duration. Empty string only if there is no transcript.",
    'Return ONLY JSON: {"cards":[{"event_id":string,"title":string(<=8 words),"diagnosis":string(<=30 words),"cut_instruction":string,"script_rewrite":string}]}',
    "Events:",
    JSON.stringify(events),
  ].join("\n");
}

export function parseCards(text: string, req: DiagnoseRequest): FixCard[] {
  const cleaned = text.replace(/^```(?:json)?/m, "").replace(/```\s*$/m, "").trim();
  const start = cleaned.indexOf("{");
  const end = cleaned.lastIndexOf("}");
  const obj = JSON.parse(start >= 0 ? cleaned.slice(start, end + 1) : cleaned);
  const cards: unknown[] = Array.isArray(obj) ? obj : obj.cards;
  if (!Array.isArray(cards)) throw new Error("LLM response has no cards array");
  const byId = new Map(req.events.map((e) => [e.id, e]));
  return cards
    .map((c) => c as Partial<FixCard>)
    .filter((c) => isStr(c.event_id) && byId.has(c.event_id))
    .map((c) => ({
      event_id: c.event_id!,
      title: String(c.title ?? "Fix this moment").slice(0, 80),
      diagnosis: String(c.diagnosis ?? "").slice(0, 400),
      cut_instruction: String(c.cut_instruction ?? "").slice(0, 600),
      script_rewrite: String(c.script_rewrite ?? "").slice(0, 600),
      target_words: targetWords(byId.get(c.event_id!)!, req.words_per_second),
    }));
}

// ----------------------------------------------------------------------------
// Deterministic fallback: works with zero API keys so the product is usable at $0.
const RULES: Record<FlaggedEvent["type"], { title: string; diagnosis: string; cut: string; script: string }> = {
  attention_drop: {
    title: "Attention slips here",
    diagnosis: "Nothing new happens for too long, so viewers are likely to drift or swipe away.",
    cut: "Add a pattern interrupt at {t}: a hard cut to a new angle, a punch-in zoom, or B-roll that shows what is being said. Trim any pause longer than 0.4 s.",
    script: "Open the line with a question or a surprising claim, then pay it off immediately.",
  },
  overload_spike: {
    title: "Too much at once",
    diagnosis: "Dense wording lands while the screen is also busy, so the point gets lost.",
    cut: "Between {t}, simplify the frame: hold one clean shot, remove competing text, and add a single on-screen keyword. Consider slowing the edit by one cut.",
    script: "Split the idea into one short sentence with one concrete example; drop jargon and lists.",
  },
  av_decouple: {
    title: "Picture and sound disconnect",
    diagnosis: "What viewers hear is not reinforced by what they see, which weakens recall.",
    cut: "Around {t}, match visuals to the narration: cut on the spoken keyword, sync a sound effect or music hit to the visual change, or show the object being described.",
    script: "Name the thing that is on screen right now so the words and image point to the same idea.",
  },
  comprehension_dead_zone: {
    title: "The message isn't landing",
    diagnosis: "This stretch is hard to follow, so viewers lose the thread of the story.",
    cut: "Around {t}, add a visual anchor: a simple diagram, caption, or recap card that states the takeaway in five words.",
    script: "Restate the point in everyday words and connect it to why the viewer should care.",
  },
};

const fmt = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, "0")}`;

export function ruleBasedCards(req: DiagnoseRequest): FixCard[] {
  return req.events.map((e) => {
    const r = RULES[e.type];
    const tw = targetWords(e, req.words_per_second);
    return {
      event_id: e.id,
      title: r.title,
      diagnosis: r.diagnosis,
      cut_instruction: r.cut.replace("{t}", `${fmt(e.start_s)}–${fmt(e.end_s)}`),
      script_rewrite: e.transcript_context.length ? `${r.script} (aim for ~${tw} words to keep timing)` : "",
      target_words: tw,
    };
  });
}
