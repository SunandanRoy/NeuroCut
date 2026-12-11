import { test } from "node:test";
import assert from "node:assert/strict";
import raw from "./sampleData.json" with { type: "json" };
import { composite, driverAt, driverTrack, editStats, findings, focusAt, keyMoments, languageName, objectRuns, rating, unclearAt, whatIf } from "./insights.ts";
import { systemLevels } from "./brain.ts";
import type { AnalysisResult, Variant } from "./types.ts";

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

test("rating, stats, findings and moments are well-formed", () => {
  assert.equal(rating(60).label, "Strong");
  assert.equal(rating(10).label, "Weak");
  for (const v of all) {
    const st = editStats(v);
    assert.ok(st.shots >= 1 && st.avgShotS > 0);
    const f = findings(v);
    assert.ok(f.length >= 1 && f.length <= 6);
    const [peak, dip] = keyMoments(v);
    assert.ok(peak.value >= dip.value);
  }
});

test("object runs merge consecutive identical labels", () => {
  const v = {
    ...all[0],
    duration_s: 4,
    objects: [
      { t: 0, labels: [{ name: "dog", p: 0.8 }] },
      { t: 1, labels: [{ name: "dog", p: 0.6 }] },
      { t: 2, labels: [{ name: "cat", p: 0.9 }] },
      { t: 3, labels: [] },
    ],
  } as Variant;
  const runs = objectRuns(v);
  assert.equal(runs.length, 2);
  assert.deepEqual([runs[0].name, runs[0].start, runs[0].end], ["dog", 0, 2]);
  assert.ok(Math.abs(runs[0].p - 0.7) < 1e-9);
});

test("system levels stay in 0-100", () => {
  const lv = systemLevels(all[0].summary);
  for (const x of Object.values(lv)) assert.ok(x >= 0 && x <= 100);
  assert.equal(Object.keys(lv).length, 7);
});

test("schema 1.2 extras: unclear words, picture/sound track, focus maps", () => {
  const v = data.single.variants[0];
  const u = v.speech!.unclear[0];
  assert.equal(unclearAt(v, u.start + 0.01)?.text, u.text);
  assert.ok(findings(v).some((f) => f.title.includes("hard to catch")));
  assert.equal(languageName("en"), "English");
  assert.equal(driverTrack(v), null); // demo engine is not neural
  const n = v.times.length;
  const w: Variant = {
    ...v,
    drivers: { picture: v.times.map((_, i) => (i < n / 2 ? 80 : 30)) },
    objects: [{ t: 0, labels: [{ name: "dog", p: 0.9 }], focus: "f".repeat(64) }],
  };
  assert.equal(driverAt(w, 0), 80);
  assert.equal(driverAt(w, v.duration_s), 30);
  assert.equal(focusAt(w, 3)?.name, "dog");
  const flat: Variant = { ...v, drivers: { picture: v.times.map(() => 50) } };
  assert.equal(driverTrack(flat), null); // too flat to show
});
