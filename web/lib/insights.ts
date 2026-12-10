// Pure, deterministic insights derived from an analysis result: grade,
// personality, badges, key moments and "what if you fixed it" estimates.
// No network, no model: safe in Demo Mode and unit-tested.
import { METRICS, type FlaggedEvent, type MetricKey, type Variant } from "./types.ts";

type Curves = Record<MetricKey, number[]>;
const mean = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 0);
const round1 = (x: number) => Math.round(x * 10) / 10;

/** NeuroScore: same formula as ml-worker atlas_mapper.composite(). */
export function composite(m: Curves): number {
  const overload = mean(m.cognitive_load.map((v) => Math.max(v - 60, 0)));
  return (
    0.35 * mean(m.attention) +
    0.25 * mean(m.comprehension) +
    0.15 * mean(m.emotional_salience) +
    0.15 * mean(m.av_sync) -
    0.5 * overload
  );
}

export interface Grade {
  letter: "S" | "A" | "B" | "C" | "D";
  label: string;
  tone: string; // CSS colour
}

/** NeuroScore is about 45 for a cut where every metric sits at its 50 baseline. */
export function grade(score: number): Grade {
  if (score >= 55) return { letter: "S", label: "Scroll-stopper", tone: "#f5c84b" };
  if (score >= 49) return { letter: "A", label: "Strong", tone: "#3fd99a" };
  if (score >= 42) return { letter: "B", label: "Solid", tone: "#5aa9ff" };
  if (score >= 36) return { letter: "C", label: "Needs work", tone: "#f2994a" };
  return { letter: "D", label: "Rework it", tone: "#ff6b6b" };
}

export interface Persona {
  name: string;
  emoji: string;
  blurb: string;
}

/** A playful "video personality" from the metric profile. */
export function persona(v: Variant): Persona {
  const s = v.summary;
  const att = s.attention, comp = s.comprehension, load = s.cognitive_load, emo = s.emotional_salience, sync = s.av_sync;
  if (att >= 58 && emo >= 58) return { name: "The Thrill Ride", emoji: "🎢", blurb: "High attention and high feeling. Built to be watched to the end." };
  if (load >= 60 && comp < 50) return { name: "The Firehose", emoji: "🚒", blurb: "Lots of information, not enough room to absorb it." };
  if (comp >= 56 && load <= 52) return { name: "The Great Explainer", emoji: "🧑‍🏫", blurb: "Clear and easy to follow. The message lands." };
  if (emo >= 58) return { name: "The Heartstring", emoji: "🎻", blurb: "Emotion leads. Viewers feel it more than they analyse it." };
  if (s.hook_score >= 60 && att < 52) return { name: "The Fast Fade", emoji: "🎆", blurb: "A strong opening that loses steam after the hook." };
  if (s.hook_score < 45 && att >= 50) return { name: "The Slow Burn", emoji: "🕯️", blurb: "Takes a while to grab people, then holds them." };
  if (sync >= 60) return { name: "The Music Video", emoji: "🎧", blurb: "Picture and sound move as one. Tight editing." };
  if (att < 44) return { name: "The Wallpaper", emoji: "🖼️", blurb: "Pleasant but easy to look away from." };
  return { name: "The All-Rounder", emoji: "🧭", blurb: "Balanced across the board, with room to push one strength." };
}

export interface Badge {
  id: string;
  emoji: string;
  name: string;
  how: string;
  earned: boolean;
}

export function badges(v: Variant): Badge[] {
  const s = v.summary;
  const high = v.flagged_events.filter((e) => e.severity === "high").length;
  const peakAtt = Math.max(...v.metrics.attention);
  return [
    { id: "hook", emoji: "🪝", name: "Hook Hero", how: "Hook score 60+ in the first 6 s", earned: s.hook_score >= 60 },
    { id: "clean", emoji: "🧼", name: "Clean Cut", how: "No high-severity flagged moments", earned: high === 0 },
    { id: "sync", emoji: "🥁", name: "In the Pocket", how: "Average picture/sound sync 60+", earned: s.av_sync >= 60 },
    { id: "feels", emoji: "💗", name: "Mind Mover", how: "Average emotional pull 55+", earned: s.emotional_salience >= 55 },
    { id: "clear", emoji: "💡", name: "Crystal Clear", how: "Comprehension 55+ with load under 55", earned: s.comprehension >= 55 && s.cognitive_load < 55 },
    { id: "peak", emoji: "⚡", name: "Spike Maker", how: "At least one attention peak of 80+", earned: peakAtt >= 80 },
  ];
}

export interface Moment {
  kind: "peak" | "dip";
  metric: MetricKey;
  t: number;
  value: number;
}

/** The single best and worst moments of the video, by attention. */
export function keyMoments(v: Variant): Moment[] {
  const a = v.metrics.attention;
  if (!a.length) return [];
  let hi = 0, lo = 0;
  a.forEach((x, i) => {
    if (x > a[hi]) hi = i;
    if (x < a[lo]) lo = i;
  });
  return [
    { kind: "peak", metric: "attention", t: v.times[hi], value: a[hi] },
    { kind: "dip", metric: "attention", t: v.times[lo], value: a[lo] },
  ];
}

/** Curves with the given flagged moments brought back to their local baseline:
 *  "what if this moment performed like the footage around it". */
export function patchedCurves(v: Variant, events: FlaggedEvent[]): Curves {
  const out = Object.fromEntries(METRICS.map((m) => [m, [...v.metrics[m]]])) as Curves;
  for (const e of events) {
    const series = out[e.metric];
    const isSpike = e.type === "overload_spike";
    v.times.forEach((t, i) => {
      if (t < e.start_s - 1e-6 || t > e.end_s + 1e-6) return;
      series[i] = isSpike ? Math.min(series[i], e.baseline) : Math.max(series[i], e.baseline);
    });
  }
  return out;
}

export interface WhatIf {
  before: number;
  after: number;
  gain: number;
  metricGains: Record<MetricKey, number>;
}

export function whatIf(v: Variant, events: FlaggedEvent[]): WhatIf {
  const after = patchedCurves(v, events);
  const before = composite(v.metrics);
  const a = composite(after);
  const metricGains = Object.fromEntries(
    METRICS.map((m) => [m, round1(mean(after[m]) - mean(v.metrics[m]))]),
  ) as Record<MetricKey, number>;
  return { before: round1(before), after: round1(a), gain: round1(a - before), metricGains };
}

/** Attention as a 0-1 strip for a heat bar under the video. */
export function heatStrip(v: Variant): number[] {
  return v.metrics.attention.map((x) => Math.max(0, Math.min(1, x / 100)));
}
