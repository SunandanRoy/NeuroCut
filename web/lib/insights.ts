// Pure, deterministic insights derived from an analysis result: rating,
// editing stats, written findings and "what if you fixed it" estimates.
// No network, no model: safe in Demo Mode and unit-tested.
import { METRICS, METRIC_LABELS, type FlaggedEvent, type MetricKey, type Variant } from "./types.ts";

type Curves = Record<MetricKey, number[]>;
const mean = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 0);
const round1 = (x: number) => Math.round(x * 10) / 10;
export const fmt = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, "0")}`;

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

/** About 45 = every metric at its typical (50) level. */
export const TYPICAL_SCORE = 45;

export interface Rating {
  label: "Strong" | "Above typical" | "Typical" | "Below typical" | "Weak";
  tone: "good" | "neutral" | "warn" | "bad";
  color: string;
}

export function rating(score: number): Rating {
  if (score >= 52) return { label: "Strong", tone: "good", color: "var(--status-good)" };
  if (score >= 47) return { label: "Above typical", tone: "good", color: "var(--status-good)" };
  if (score >= 43) return { label: "Typical", tone: "neutral", color: "var(--text-secondary)" };
  if (score >= 38) return { label: "Below typical", tone: "warn", color: "var(--status-medium)" };
  return { label: "Weak", tone: "bad", color: "var(--status-high)" };
}

export interface EditStats {
  shots: number;
  avgShotS: number;
  longestShot: { start: number; end: number };
  cutsPerMin: number;
  wordsPerMin: number;
  hasScene: boolean;
}

export function editStats(v: Variant): EditStats {
  const cuts = (v.scene?.cuts ?? []).filter((c) => c > 0.25 && c < v.duration_s - 0.25);
  const bounds = [0, ...cuts, v.duration_s];
  let longest = { start: 0, end: v.duration_s };
  let best = -1;
  for (let i = 0; i < bounds.length - 1; i++) {
    const len = bounds[i + 1] - bounds[i];
    if (len > best) {
      best = len;
      longest = { start: bounds[i], end: bounds[i + 1] };
    }
  }
  const t = v.transcript;
  const span = t.length > 1 ? t[t.length - 1].end - t[0].start : 0;
  return {
    shots: bounds.length - 1,
    avgShotS: round1(v.duration_s / (bounds.length - 1)),
    longestShot: longest,
    cutsPerMin: round1((cuts.length / Math.max(v.duration_s, 1)) * 60),
    wordsPerMin: span > 0 ? Math.round((t.length / span) * 60) : 0,
    hasScene: !!v.scene,
  };
}

export interface Finding {
  kind: "strength" | "risk" | "info";
  title: string;
  detail: string;
  t?: number;
}

/** Plain-language findings, most important first. */
export function findings(v: Variant): Finding[] {
  const s = v.summary;
  const out: Finding[] = [];
  const st = editStats(v);

  if (s.hook_score >= 55) out.push({ kind: "strength", title: "Strong opening", detail: `Attention in the first 6 s is ${Math.round(s.hook_score)}, above the typical 50. Viewers are likely to stay past the hook.`, t: 0 });
  else if (s.hook_score < 47) out.push({ kind: "risk", title: "Weak opening", detail: `Attention in the first 6 s is ${Math.round(s.hook_score)}. Open with movement, a face or a question to stop the scroll.`, t: 0 });

  const high = [...v.flagged_events].filter((e) => e.severity === "high").sort((a, b) => b.magnitude - a.magnitude);
  if (high[0]) {
    const e = high[0];
    out.push({
      kind: "risk",
      title: `Largest problem at ${fmt(e.start_s)}`,
      detail: `${METRIC_LABELS[e.metric]} moves ${Math.round(Math.abs(e.value - e.baseline))} points away from the surrounding footage between ${fmt(e.start_s)} and ${fmt(e.end_s)}.`,
      t: e.start_s,
    });
  }

  if (st.hasScene && st.shots >= 1) {
    const len = st.longestShot.end - st.longestShot.start;
    const att = v.metrics.attention;
    const i0 = v.times.findIndex((x) => x >= st.longestShot.start);
    const i1 = v.times.findIndex((x) => x >= st.longestShot.end - 0.01);
    const seg = att.slice(Math.max(0, i0), i1 < 0 ? att.length : i1 + 1);
    const drift = seg.length > 1 ? seg[seg.length - 1] - seg[0] : 0;
    if (len >= 8)
      out.push({
        kind: drift < -8 ? "risk" : "info",
        title: `Longest shot runs ${Math.round(len)} s`,
        detail:
          drift < -8
            ? `Attention falls ${Math.round(-drift)} points across the shot from ${fmt(st.longestShot.start)}. Consider a cut, insert or zoom part-way through.`
            : `From ${fmt(st.longestShot.start)}. Attention holds, so the shot length is not hurting.`,
        t: st.longestShot.start,
      });
  }

  if (st.wordsPerMin >= 190) out.push({ kind: "risk", title: "Fast delivery", detail: `About ${st.wordsPerMin} words per minute. Above ~180, comprehension usually suffers on dense topics.` });
  else if (st.wordsPerMin > 0 && st.wordsPerMin < 110) out.push({ kind: "info", title: "Slow delivery", detail: `About ${st.wordsPerMin} words per minute. Tightening pauses can lift attention.` });

  if (s.av_sync >= 60) out.push({ kind: "strength", title: "Picture and sound move together", detail: `Synchrony averages ${Math.round(s.av_sync)}: edits and audio reinforce each other.` });
  else if (s.av_sync < 45) out.push({ kind: "risk", title: "Picture and sound drift apart", detail: `Synchrony averages ${Math.round(s.av_sync)}. Cut on beats and match visuals to what is being said.` });

  if (s.cognitive_load >= 58) out.push({ kind: "risk", title: "Heavy cognitive load", detail: `Load averages ${Math.round(s.cognitive_load)}. Split dense lines and show one idea per shot.` });
  if (s.emotional_salience >= 56) out.push({ kind: "strength", title: "Emotionally engaging", detail: `Emotional salience averages ${Math.round(s.emotional_salience)}, which helps memory and sharing.` });

  const unclear = v.speech?.unclear ?? [];
  if (unclear.length) {
    const u = unclear[0];
    out.push({
      kind: "risk",
      title: unclear.length === 1 ? "A word may be hard to catch" : `${unclear.length} spots may be hard to catch`,
      detail: `The speech recogniser struggled with "${u.text}" at ${fmt(u.start)}${unclear.length > 1 ? " and elsewhere" : ""}. Check mic level and music under the voice, or add captions. Names and technical terms can trigger this too.`,
      t: u.start,
    });
  }

  const pic = driverTrack(v);
  if (pic) {
    const mean = pic.reduce((a, b) => a + b, 0) / pic.length;
    if (mean >= 62)
      out.push({ kind: "info", title: "The picture carries this video", detail: `About ${Math.round(mean)}% of the predicted response comes from the visuals, so it should hold up when played muted.` });
    else if (mean <= 38)
      out.push({ kind: "info", title: "The sound carries this video", detail: `About ${Math.round(100 - mean)}% of the predicted response comes from the soundtrack. Most feeds autoplay muted: add captions and on-screen text.` });
  }

  const order = { risk: 0, strength: 1, info: 2 };
  return out.sort((a, b) => order[a.kind] - order[b.kind]).slice(0, 6);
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

/** Top object label in effect at time t (labels are ~1 per second). */
export function objectsAt(v: Variant, t: number): { name: string; p: number }[] {
  const o = v.objects ?? [];
  if (!o.length) return [];
  let best = o[0];
  for (const f of o) if (f.t <= t + 0.01) best = f;
  return best.labels;
}

/** Contiguous runs of the same top label, for the timeline's object track. */
export function objectRuns(v: Variant): { name: string; start: number; end: number; p: number }[] {
  const o = v.objects ?? [];
  const runs: { name: string; start: number; end: number; p: number; n: number }[] = [];
  o.forEach((f, i) => {
    const top = f.labels[0];
    const end = i + 1 < o.length ? o[i + 1].t : v.duration_s;
    if (!top) return;
    const last = runs[runs.length - 1];
    if (last && last.name === top.name && Math.abs(last.end - f.t) < 1.01) {
      last.end = end;
      last.p += top.p;
      last.n += 1;
    } else runs.push({ name: top.name, start: f.t, end, p: top.p, n: 1 });
  });
  return runs.map((r) => ({ name: r.name, start: r.start, end: r.end, p: r.p / r.n }));
}

/** Picture share track (0-100 on `times`), or null when missing or too flat to mean anything. */
export function driverTrack(v: Variant): number[] | null {
  const p = v.drivers?.picture;
  if (!p || p.length < 2 || p.length !== v.times.length) return null;
  return Math.max(...p) - Math.min(...p) >= 8 ? p : null;
}

/** Picture share at time t (0-100), or null. */
export function driverAt(v: Variant, t: number): number | null {
  const p = driverTrack(v);
  if (!p) return null;
  const ts = v.times;
  if (t <= ts[0]) return p[0];
  for (let i = 1; i < ts.length; i++) {
    if (t <= ts[i]) return p[i - 1] + ((p[i] - p[i - 1]) * (t - ts[i - 1])) / (ts[i] - ts[i - 1]);
  }
  return p[p.length - 1];
}

/** Focus map + label of the latest sampled frame at or before t. */
export function focusAt(v: Variant, t: number): { focus: string; name: string } | null {
  const o = v.objects ?? [];
  let best: (typeof o)[number] | null = null;
  for (const f of o) if (f.t <= t + 0.01) best = f;
  if (!best?.focus || !best.labels[0]) return null;
  return { focus: best.focus, name: best.labels[0].name };
}

/** Unclear phrase being spoken at time t. */
export function unclearAt(v: Variant, t: number) {
  return (v.speech?.unclear ?? []).find((u) => t >= u.start - 0.15 && t <= u.end + 0.15) ?? null;
}

/** "en" -> "English" (falls back to the code). */
export function languageName(code: string): string {
  try {
    return new Intl.DisplayNames(["en"], { type: "language" }).of(code) ?? code;
  } catch {
    return code;
  }
}
