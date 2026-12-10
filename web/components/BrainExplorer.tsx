"use client";
import { fmtTime } from "./MetricChart";
import BrainMap from "./BrainMap";
import { Meter, SectionTitle } from "./ui";
import { BRAIN_SYSTEMS, METRIC_COLORS, SYSTEM_BY_ID, systemColor, systemLevels, type SystemId } from "@/lib/brain";
import { METRIC_LABELS, type Variant } from "@/lib/types";

function verdict(level: number): { text: string; tag: string } {
  if (level >= 60) return { text: "Working hard", tag: "🔥 High" };
  if (level >= 52) return { text: "Engaged", tag: "↗ Above typical" };
  if (level >= 45) return { text: "Ticking over", tag: "→ Typical" };
  return { text: "Quiet", tag: "↘ Below typical" };
}

export default function BrainExplorer({
  variant,
  selected,
  onSelect,
  onJump,
}: {
  variant: Variant;
  selected: SystemId;
  onSelect: (id: SystemId) => void;
  onJump: (t: number) => void;
}) {
  const avg = systemLevels(variant.summary);
  const sys = SYSTEM_BY_ID[selected];
  const primary = sys.id === "Cont" ? "cognitive_load" : sys.metrics[0];
  const curve = variant.metrics[primary];
  const peakIdx = curve.reduce((b, x, i) => (x > curve[b] ? i : b), 0);
  const lowIdx = curve.reduce((b, x, i) => (x < curve[b] ? i : b), 0);
  const v = verdict(avg[sys.id]);
  const related = variant.flagged_events.filter((e) => sys.metrics.includes(e.metric) || (sys.id === "Cont" && e.metric === "cognitive_load"));

  return (
    <section className="card fade-up p-5">
      <SectionTitle
        kicker="Brain explorer"
        title="Which parts of the brain your video is working"
        sub="NeuroCut predicts activity across the cortex and groups it into 7 large brain systems. Here is what each does and how your video drives it."
      />
      <div className="grid gap-5 lg:grid-cols-[minmax(0,5fr)_minmax(0,6fr)]">
        <div>
          <BrainMap levels={avg} selected={selected} onSelect={onSelect} />
          <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-4 lg:grid-cols-2 xl:grid-cols-4">
            {BRAIN_SYSTEMS.map((s) => (
              <button
                key={s.id}
                onClick={() => onSelect(s.id)}
                className={`rounded-xl border p-2 text-left text-xs transition ${
                  selected === s.id ? "border-white/40 bg-white/10" : "border-[var(--border)] hover:bg-white/5"
                }`}
              >
                <div className="flex items-center gap-1 font-semibold">
                  <span>{s.emoji}</span>
                  <span className="truncate">{s.name}</span>
                </div>
                <div className="mt-1.5">
                  <Meter value={avg[s.id]} color={systemColor(s.id)} />
                </div>
              </button>
            ))}
          </div>
        </div>

        <div key={sys.id} className="fade-up space-y-4">
          <div className="flex items-start gap-3">
            <div
              className="flex h-14 w-14 shrink-0 items-center justify-center rounded-2xl text-3xl"
              style={{ background: `color-mix(in oklab, ${systemColor(sys.id)} 25%, transparent)`, boxShadow: `0 0 24px ${systemColor(sys.id)}` }}
            >
              {sys.emoji}
            </div>
            <div className="min-w-0">
              <h4 className="text-xl font-bold">{sys.name}</h4>
              <p className="text-sm muted">The part of the brain that {sys.nickname}.</p>
              <p className="mt-0.5 text-xs muted">📍 {sys.where}</p>
            </div>
            <span className="chip ml-auto shrink-0">{v.tag}</span>
          </div>

          <p className="text-sm">{sys.does}</p>

          <div className="rounded-xl border border-[var(--border)] bg-white/[0.03] p-3 text-sm">
            <div className="mb-1 text-xs font-semibold uppercase tracking-wide muted">In your video</div>
            <p>
              <b>{v.text}</b> on average ({Math.round(avg[sys.id])}, typical is 50). Busiest at{" "}
              <button className="underline decoration-dotted" onClick={() => onJump(variant.times[peakIdx])}>
                {fmtTime(variant.times[peakIdx])}
              </button>
              , quietest at{" "}
              <button className="underline decoration-dotted" onClick={() => onJump(variant.times[lowIdx])}>
                {fmtTime(variant.times[lowIdx])}
              </button>
              .{" "}
              {related.length > 0
                ? `${related.length} flagged moment${related.length > 1 ? "s" : ""} involve this system.`
                : "No flagged moments involve this system."}
            </p>
            <div className="mt-2 flex flex-wrap gap-1.5">
              {sys.metrics.map((m) => (
                <span key={m} className="chip">
                  <span className="h-2 w-2 rounded-full" style={{ background: METRIC_COLORS[m] }} />
                  Feeds {METRIC_LABELS[m]}
                </span>
              ))}
            </div>
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <div className="rounded-xl border border-[#3fd99a]/25 bg-[#3fd99a]/5 p-3">
              <div className="mb-1 text-xs font-semibold text-[#3fd99a]">⬆ Lights it up</div>
              <ul className="space-y-1 text-sm">
                {sys.triggers.map((t) => (
                  <li key={t}>• {t}</li>
                ))}
              </ul>
            </div>
            <div className="rounded-xl border border-[#f2994a]/25 bg-[#f2994a]/5 p-3">
              <div className="mb-1 text-xs font-semibold text-[#f2994a]">⬇ Switches it off</div>
              <ul className="space-y-1 text-sm">
                {sys.drains.map((t) => (
                  <li key={t}>• {t}</li>
                ))}
              </ul>
            </div>
          </div>
          <p className="text-[11px] muted">For the curious: {sys.science}.</p>
        </div>
      </div>
    </section>
  );
}
