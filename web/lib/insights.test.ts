import { test } from "node:test";
import assert from "node:assert/strict";
import raw from "./sampleData.json" with { type: "json" };
import { badges, composite, grade, keyMoments, persona, whatIf } from "./insights.ts";
import { systemLevels } from "./brain.ts";
import type { AnalysisResult } from "./types.ts";

const data = raw as unknown as Record<string, AnalysisResult>;
const all = Object.values(data).flatMap((r) => r.variants);

test("composite matches the worker's NeuroScore", () => {
  for (const v of all) assert.ok(Math.abs(composite(v.metrics) - v.summary.neuro_score) < 0.11, v.label);
});

test("fixing flagged moments never lowers the score", () => {
  for (const v of all) {
    const w = whatIf(v, v.flagged_events);
    assert.ok(w.gain >= 0, `${v.label}: ${w.gain}`);
    assert.equal(whatIf(v, []).gain, 0);
  }
});

test("grade, persona, badges and moments are well-formed", () => {
  assert.equal(grade(70).letter, "S");
  assert.equal(grade(10).letter, "D");
  for (const v of all) {
    assert.ok(persona(v).name.length > 0);
    assert.equal(badges(v).length, 6);
    const [peak, dip] = keyMoments(v);
    assert.ok(peak.value >= dip.value);
  }
});

test("system levels stay in 0-100", () => {
  const lv = systemLevels(all[0].summary);
  for (const x of Object.values(lv)) assert.ok(x >= 0 && x <= 100);
  assert.equal(Object.keys(lv).length, 7);
});
