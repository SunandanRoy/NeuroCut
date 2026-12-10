"use client";
import { useMemo, useState } from "react";
import { CountUp, ScoreRing } from "./ui";
import { fmtTime } from "./MetricChart";
import { badges, grade, keyMoments, persona } from "@/lib/insights";
import { renderShareCard } from "@/lib/shareCard";
import { METRICS, METRIC_LABELS, type Engine, type Variant } from "@/lib/types";
import { METRIC_COLORS, METRIC_STORY } from "@/lib/brain";

export default function ReportCard({
  variant,
  engine,
  onJump,
}: {
  variant: Variant;
  engine: Engine;
  onJump: (t: number) => void;
}) {
  const s = variant.summary;
  const gr = grade(s.neuro_score);
  const p = useMemo(() => persona(variant), [variant]);
  const bs = useMemo(() => badges(variant), [variant]);
  const moments = useMemo(() => keyMoments(variant), [variant]);
  const [sharing, setSharing] = useState("");

  const best = [...METRICS].filter((m) => m !== "cognitive_load").sort((a, b) => s[b] - s[a])[0];
  const worst = [...METRICS].filter((m) => m !== "cognitive_load").sort((a, b) => s[a] - s[b])[0];

  async function share() {
    setSharing("Rendering…");
    try {
      const blob = await renderShareCard(variant, engine);
      const file = new File([blob], `neurocut-${variant.label.replace(/\W+/g, "-").toLowerCase()}.png`, { type: "image/png" });
      const nav = navigator as Navigator & { canShare?: (d: ShareData) => boolean };
      if (nav.canShare?.({ files: [file] })) {
        await nav.share({ files: [file], title: "My NeuroCut score" });
      } else {
        const a = document.createElement("a");
        a.href = URL.createObjectURL(blob);
        a.download = file.name;
        a.click();
        setTimeout(() => URL.revokeObjectURL(a.href), 2000);
      }
      setSharing("Saved ✓");
    } catch {
      setSharing("");
    } finally {
      setTimeout(() => setSharing(""), 2000);
    }
  }

  return (
    <section className="card card-glow fade-up overflow-hidden p-5">
      <div className="grid gap-6 lg:grid-cols-[auto_minmax(0,1fr)_minmax(0,1fr)]">
        <div className="flex flex-col items-center gap-2">
          <ScoreRing value={(s.neuro_score / 70) * 100} color={gr.tone} size={150}>
            <span className="text-5xl font-black leading-none" style={{ color: gr.tone, textShadow: `0 0 24px ${gr.tone}` }}>
              {gr.letter}
            </span>
            <span className="mt-1 text-xs muted">{gr.label}</span>
          </ScoreRing>
          <div className="text-center">
            <div className="text-xs muted">NeuroScore</div>
            <div className="text-2xl font-bold tabular-nums">
              <CountUp value={s.neuro_score} decimals={1} />
            </div>
          </div>
        </div>

        <div className="space-y-3">
          <div>
            <div className="text-[11px] font-semibold uppercase tracking-[0.18em] text-[var(--accent-2)]">Video personality</div>
            <div className="flex items-center gap-2 text-2xl font-bold">
              <span>{p.emoji}</span>
              {p.name}
            </div>
            <p className="text-sm muted">{p.blurb}</p>
          </div>
          <div className="grid grid-cols-2 gap-2 text-sm">
            <div className="rounded-xl border border-[var(--border)] bg-white/[0.03] p-3">
              <div className="text-xs muted">Strongest signal</div>
              <div className="font-semibold" style={{ color: METRIC_COLORS[best] }}>
                {METRIC_STORY[best].icon} {METRIC_LABELS[best]} {Math.round(s[best])}
              </div>
            </div>
            <div className="rounded-xl border border-[var(--border)] bg-white/[0.03] p-3">
              <div className="text-xs muted">Weakest signal</div>
              <div className="font-semibold" style={{ color: METRIC_COLORS[worst] }}>
                {METRIC_STORY[worst].icon} {METRIC_LABELS[worst]} {Math.round(s[worst])}
              </div>
            </div>
            <div className="rounded-xl border border-[var(--border)] bg-white/[0.03] p-3">
              <div className="text-xs muted">Hook (first 6 s)</div>
              <div className="text-xl font-bold tabular-nums">
                <CountUp value={s.hook_score} />
              </div>
            </div>
            <div className="rounded-xl border border-[var(--border)] bg-white/[0.03] p-3">
              <div className="text-xs muted">Flagged moments</div>
              <div className="text-xl font-bold tabular-nums">{variant.flagged_events.length}</div>
            </div>
          </div>
          <div className="flex flex-wrap gap-2">
            {moments.map((m) => (
              <button key={m.kind} onClick={() => onJump(m.t)} className="btn-ghost px-3 py-1.5 text-xs">
                {m.kind === "peak" ? "⚡ Best moment" : "🕳️ Biggest dip"} at {fmtTime(m.t)} · attention {Math.round(m.value)}
              </button>
            ))}
          </div>
        </div>

        <div className="space-y-3">
          <div className="flex items-center justify-between">
            <div className="text-[11px] font-semibold uppercase tracking-[0.18em] text-[var(--accent-2)]">
              Badges · {bs.filter((b) => b.earned).length}/{bs.length}
            </div>
            <button onClick={share} className="btn-primary px-3 py-1.5 text-xs" disabled={!!sharing && sharing !== "Saved ✓"}>
              {sharing || "📸 Share score card"}
            </button>
          </div>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
            {bs.map((b) => (
              <div
                key={b.id}
                title={b.how}
                className={`rounded-xl border p-2 text-center transition ${
                  b.earned ? "border-[var(--accent)]/50 bg-[var(--accent)]/10" : "border-[var(--border)] opacity-40 grayscale"
                }`}
              >
                <div className="text-2xl">{b.emoji}</div>
                <div className="text-xs font-semibold">{b.name}</div>
                <div className="text-[10px] leading-tight muted">{b.earned ? "Unlocked" : b.how}</div>
              </div>
            ))}
          </div>
        </div>
      </div>
    </section>
  );
}
