"use client";
import { useMemo, useState } from "react";
import { fmtTime } from "./MetricChart";
import { CountUp, ScoreRing } from "./ui";
import { grade, whatIf } from "@/lib/insights";
import { METRIC_COLORS, METRIC_SYSTEMS, SYSTEM_BY_ID } from "@/lib/brain";
import { METRICS, METRIC_LABELS, type Variant } from "@/lib/types";

export const EVENT_PLAIN = {
  attention_drop: { emoji: "🕳️", name: "Attention drop", plain: "Viewers' focus sags here. On a feed, this is where they swipe away." },
  overload_spike: { emoji: "🤯", name: "Overload", plain: "Too much to take in at once, so viewers stop processing." },
  av_decouple: { emoji: "🔇", name: "Picture/sound mismatch", plain: "What viewers see and what they hear stop matching." },
  comprehension_dead_zone: { emoji: "🌫️", name: "Message not landing", plain: "Words pass by without turning into meaning." },
} as const;

/** "What if you fixed it?" Toggle flagged moments and see the projected score. */
export default function ImpactSimulator({ variant }: { variant: Variant }) {
  const events = variant.flagged_events;
  const [on, setOn] = useState<Set<string>>(() => new Set(events.map((e) => e.id)));
  const chosen = events.filter((e) => on.has(e.id));
  const w = useMemo(() => whatIf(variant, chosen), [variant, chosen]);
  const before = grade(w.before);
  const after = grade(w.after);
  const helped = new Set(chosen.flatMap((e) => METRIC_SYSTEMS[e.metric]));

  if (!events.length) return null;
  return (
    <div className="rounded-2xl border border-[var(--accent)]/30 bg-gradient-to-br from-[var(--accent)]/10 to-transparent p-4">
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <div className="mr-auto">
          <div className="text-[11px] font-semibold uppercase tracking-[0.18em] text-[var(--accent-2)]">What if you fix it?</div>
          <div className="text-sm muted">Pick moments to fix and see how the predicted score would move.</div>
        </div>
        <button className="btn-ghost px-2 py-1 text-xs" onClick={() => setOn(new Set(events.map((e) => e.id)))}>
          All
        </button>
        <button className="btn-ghost px-2 py-1 text-xs" onClick={() => setOn(new Set())}>
          None
        </button>
      </div>
      <div className="grid gap-4 md:grid-cols-[minmax(0,1fr)_auto]">
        <div className="flex flex-wrap gap-2">
          {events.map((e) => {
            const p = EVENT_PLAIN[e.type];
            const active = on.has(e.id);
            return (
              <button
                key={e.id}
                onClick={() => {
                  const n = new Set(on);
                  n.has(e.id) ? n.delete(e.id) : n.add(e.id);
                  setOn(n);
                }}
                className={`rounded-xl border px-3 py-2 text-left text-xs transition ${
                  active ? "border-[var(--accent)] bg-[var(--accent)]/15" : "border-[var(--border)] opacity-60 hover:opacity-100"
                }`}
                aria-pressed={active}
              >
                <div className="font-semibold">
                  {active ? "✅" : "⬜"} {p.emoji} {p.name}
                </div>
                <div className="muted">
                  {fmtTime(e.start_s)}–{fmtTime(e.end_s)} · {e.severity}
                </div>
              </button>
            );
          })}
        </div>
        <div className="flex items-center gap-4">
          <div className="text-center">
            <ScoreRing value={(w.before / 70) * 100} color={before.tone} size={84} stroke={7}>
              <span className="text-2xl font-black" style={{ color: before.tone }}>{before.letter}</span>
            </ScoreRing>
            <div className="mt-1 text-xs muted">Now {w.before}</div>
          </div>
          <div className="text-2xl">→</div>
          <div className="text-center">
            <ScoreRing value={(w.after / 70) * 100} color={after.tone} size={84} stroke={7}>
              <span className="text-2xl font-black" style={{ color: after.tone }}>{after.letter}</span>
            </ScoreRing>
            <div className="mt-1 text-xs">
              <b className="text-[#3fd99a]">
                +<CountUp value={w.gain} decimals={1} ms={500} />
              </b>{" "}
              <span className="muted">→ {w.after}</span>
            </div>
          </div>
        </div>
      </div>
      {chosen.length > 0 && (
        <div className="mt-4 grid gap-3 md:grid-cols-2">
          <div className="space-y-1.5">
            {METRICS.filter((m) => w.metricGains[m] !== 0).map((m) => (
              <div key={m} className="flex items-center gap-2 text-xs">
                <span className="h-2 w-2 rounded-full" style={{ background: METRIC_COLORS[m] }} />
                <span className="w-32">{METRIC_LABELS[m]}</span>
                <b className={m === "cognitive_load" ? "text-[#4fd1ff]" : "text-[#3fd99a]"}>
                  {w.metricGains[m] > 0 ? "+" : ""}
                  {w.metricGains[m]} avg
                </b>
                {m === "cognitive_load" && <span className="muted">(less strain)</span>}
              </div>
            ))}
          </div>
          <div className="text-xs">
            <div className="mb-1 muted">Brain systems that would benefit</div>
            <div className="flex flex-wrap gap-1.5">
              {[...helped].map((id) => (
                <span key={id} className="chip">
                  {SYSTEM_BY_ID[id].emoji} {SYSTEM_BY_ID[id].name}
                </span>
              ))}
            </div>
          </div>
        </div>
      )}
      <p className="mt-3 text-[11px] muted">
        Estimate: assumes each fixed moment performs like the footage around it. Re-run the analysis on the new cut to confirm.
      </p>
    </div>
  );
}
