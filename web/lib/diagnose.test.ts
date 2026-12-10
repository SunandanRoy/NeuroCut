import assert from "node:assert/strict";
import { test } from "node:test";
import raw from "./sampleData.json" with { type: "json" };
import {
  MAX_BODY_BYTES,
  buildDiagnoseRequest,
  buildPrompt,
  parseCards,
  ruleBasedCards,
  validateRequest,
} from "./diagnose.ts";
import type { AnalysisResult } from "./types.ts";

const sample = (raw as unknown as Record<string, AnalysisResult>).single;
const req = buildDiagnoseRequest(sample, sample.variants[0]);

test("payload stays under 50 KB and validates", () => {
  assert.ok(Buffer.byteLength(JSON.stringify(req)) < MAX_BODY_BYTES);
  assert.deepEqual(validateRequest(JSON.parse(JSON.stringify(req))), req);
});

test("prompt is compact (~600 tokens)", () => {
  assert.ok(buildPrompt(req).length < 6000);
});

test("rule fallback covers every event", () => {
  const cards = ruleBasedCards(req);
  assert.equal(cards.length, req.events.length);
  assert.ok(cards.every((c) => c.target_words >= 4));
});

test("parseCards tolerates code fences and drops unknown ids", () => {
  const id = req.events[0].id;
  const txt = '```json\n{"cards":[{"event_id":"' + id + '","title":"t","diagnosis":"d","cut_instruction":"c","script_rewrite":"s"},{"event_id":"nope"}]}\n```';
  const cards = parseCards(txt, req);
  assert.equal(cards.length, 1);
  assert.equal(cards[0].event_id, id);
});

test("validateRequest rejects junk", () => {
  assert.throws(() => validateRequest({ mode: "x" }));
  assert.throws(() => validateRequest({ ...req, events: [] }));
});
