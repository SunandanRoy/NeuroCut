"use client";
import { useMemo, useState } from "react";
import { ArrowRight } from "lucide-react";
import { SEVERITY } from "./kit";
import { fmt, rating, whatIf } from "@/lib/insights";
import { METRIC_COLORS, METRIC_SYSTEMS, SYSTEM_BY_ID } from "@/lib/brain";
import { EVENT_INFO } from "@/lib/events";
import { METRICS, METRIC_LABELS, type Variant } from "@/lib/types";

/** Projected impact: choose flagged moments to fix and see the score move. */
export default function ImpactSimulator({ variant }: { variant: Variant }) {
  const events = variant.flagged_events;
  const [on, setOn] = useState<Set<string>>(() => new Set(events.map((e) => e.id)));
  const chosen = useMemo(() => events.filter((e) => on.has(e.id)), [events, on]);
  const w = useMemo(() => whatIf(variant, chosen), [variant, chosen]);
  const before = rating(w.before);
  const after = rating(w.after);
  const helped = [...new Set(chosen.flatMap((e) => METRIC_SYSTEMS[e.metric]))];
  const maxGain = Math.max(1, ...METRICS.map((m) => Math.abs(w.metricGains[m])));

  return (
    <div className="inset p-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <div className="eyebrow">Projected impact</div>
          <p className="text-[13px] muted">Select the moments you plan to fix.</p>
        </div>
        <div className="flex items-center gap-3">
          <div className="text-right">
            <div className="num text-xl font-semibold">{w.before.toFixed(1)}</div>
            <div className="text-[11px]" style={{ color: before.color }}>{before.label}</div>
          </div>
          <ArrowRight size={16} className="subtle" />
          <div>
            <div className="num text-xl font-semibold">
              {w.after.toFixed(1)}{" "}
              <span className="num text-[13px] font-medium" style={{ color: "var(--status-good)" }}>
                +{w.gain.toFixed(1)}
              </span>
            </div>
            <div className="text-[11px]" style={{ color: after.color }}>{after.label}</div>
          </div>
        </div>
      </div>

      <div className="mt-3 flex flex-wrap gap-1.5">
        {events.map((e) => {
          const active = on.has(e.id);
          const S = SEVERITY[e.severity];
          return (
            <button
              key={e.id}
              onClick={() => {
                const n = new Set(on);
                n.has(e.id) ? n.delete(e.id) : n.add(e.id);
                setOn(n);
              }}
              aria-pressed={active}
              className="tag transition"
              style={active ? { color: "var(--text-primary)", borderColor: "var(--border-strong)", background: "var(--panel-3)" } : { opacity: 0.55 }}
            >
              <span
                className="flex h-3.5 w-3.5 items-center justify-center rounded-[3px] border text-[9px]"
                style={{ borderColor: active ? "var(--text-primary)" : "var(--border-strong)", background: active ? "var(--text-primary)" : "transparent", color: "#0b0b0d" }}
              >
                {active ? "✓" : ""}
              </span>
              <S.Icon size={11} style={{ color: S.color }} />
              {EVENT_INFO[e.type].name}
              <span className="num subtle">{fmt(e.start_s)}</span>
            </button>
          );
        })}
      </div>

      {chosen.length > 0 && (
        <div className="mt-4 grid gap-4 md:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
          <div className="space-y-1.5">
            {METRICS.map((m) => {
              const g = w.metricGains[m];
              return (
                <div key={m} className="grid grid-cols-[8.5rem_minmax(0,1fr)_3.5rem] items-center gap-2 text-[12px]">
                  <span className="truncate muted">{METRIC_LABELS[m]}</span>
                  <div className="h-1.5 rounded-full bg-[var(--panel-3)]">
                    <div className="h-full rounded-full transition-all" style={{ width: `${(Math.abs(g) / maxGain) * 100}%`, background: METRIC_COLORS[m] }} />
                  </div>
                  <span className="num text-right">
                    {g > 0 ? "+" : ""}
                    {g.toFixed(1)}
                  </span>
                </div>
              );
            })}
            <p className="pt-1 text-[11px] subtle">Change in the average of each signal. A negative cognitive load change means less strain.</p>
          </div>
          <div className="text-[12px]">
            <div className="subtle mb-1">Brain systems affected</div>
            <div className="flex flex-wrap gap-1.5">
              {helped.map((id) => (
                <span key={id} className="tag">{SYSTEM_BY_ID[id].name}</span>
              ))}
            </div>
          </div>
        </div>
      )}
      <p className="mt-3 text-[11px] subtle">
        Estimate: assumes each fixed moment performs like the footage around it. Re-run the analysis on the new cut to confirm.
      </p>
    </div>
  );
}
