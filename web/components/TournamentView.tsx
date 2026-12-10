"use client";
import { useEffect, useState } from "react";
import MetricChart from "./MetricChart";
import ResultsDeck from "./ResultsDeck";
import { Confetti, CountUp, SectionTitle } from "./ui";
import { grade, persona } from "@/lib/insights";
import { METRIC_STORY } from "@/lib/brain";
import { METRICS, METRIC_LABELS, type AnalysisResult, type MetricKey } from "@/lib/types";

// Variant identity colours: fixed categorical slots 1-3 (never by rank).
export const VARIANT_COLORS = ["var(--series-1)", "var(--series-2)", "var(--series-3)"];
const MEDAL = ["🥇", "🥈", "🥉"];

export default function TournamentView({
  result,
  videoUrls = {},
}: {
  result: AnalysisResult;
  videoUrls?: Record<string, string>;
}) {
  const [metric, setMetric] = useState<MetricKey>("attention");
  const [selected, setSelected] = useState(result.winner ?? result.variants[0].id);
  const [revealed, setRevealed] = useState(false);
  const [fire, setFire] = useState(0);
  const [showTable, setShowTable] = useState(false);
  const variants = result.variants;
  const ranking = result.ranking ?? [];
  const longest = variants.reduce((a, b) => (a.times.length >= b.times.length ? a : b));
  const colorOf = (id: string) => VARIANT_COLORS[variants.findIndex((v) => v.id === id)];
  const sel = variants.find((v) => v.id === selected) ?? variants[0];
  const winner = variants.find((v) => v.id === result.winner);

  useEffect(() => {
    setRevealed(false);
    const t = setTimeout(() => {
      setRevealed(true);
      setFire(Date.now());
    }, 900);
    return () => clearTimeout(t);
  }, [result]);

  // Which cut wins each signal (cognitive load: lower is better).
  const leaderOf = (m: MetricKey) =>
    variants.reduce((a, b) => ((m === "cognitive_load" ? b.summary[m] < a.summary[m] : b.summary[m] > a.summary[m]) ? b : a));

  return (
    <div className="space-y-5">
      <Confetti fire={fire} />
      <section className="card card-glow fade-up overflow-hidden p-5">
        <SectionTitle
          kicker="Edit tournament"
          title={
            revealed && winner ? (
              <>
                🏆 <span className="gradient-text">{winner.label}</span> wins the room
              </>
            ) : (
              "Tallying the brain votes…"
            )
          }
          sub="Every cut is scored against the same pooled baseline, so the gaps between them are what matter."
        />
        <div className="grid gap-3 md:grid-cols-3">
          {ranking.map((r, i) => {
            const v = variants.find((x) => x.id === r.id)!;
            const g = grade(r.neuro_score);
            const p = persona(v);
            const isWin = r.id === result.winner;
            return (
              <button
                key={r.id}
                onClick={() => setSelected(r.id)}
                className={`relative overflow-hidden rounded-2xl border p-4 text-left transition duration-700 ${
                  selected === r.id ? "border-white/40 bg-white/[0.07]" : "border-[var(--border)] hover:bg-white/[0.04]"
                } ${revealed ? "translate-y-0 opacity-100" : "translate-y-4 opacity-0"}`}
                style={{ transitionDelay: `${(ranking.length - i) * 180}ms`, boxShadow: isWin && revealed ? "0 0 40px rgba(245,200,75,0.25)" : undefined }}
              >
                <div className="absolute inset-x-0 top-0 h-1" style={{ background: colorOf(r.id) }} />
                <div className="flex items-center justify-between">
                  <span className="text-3xl">{MEDAL[i] ?? `#${r.rank}`}</span>
                  <span className="text-4xl font-black" style={{ color: g.tone }}>{g.letter}</span>
                </div>
                <div className="mt-2 flex items-center gap-2 text-lg font-bold">
                  <span className="h-2.5 w-2.5 rounded-full" style={{ background: colorOf(r.id) }} />
                  {v.label}
                </div>
                <div className="text-xs muted">
                  {p.emoji} {p.name}
                </div>
                <div className="mt-3 flex items-end justify-between">
                  <div>
                    <div className="text-xs muted">NeuroScore</div>
                    <div className="text-3xl font-bold tabular-nums">{revealed ? <CountUp value={r.neuro_score} decimals={1} /> : "—"}</div>
                  </div>
                  <div className="text-right text-sm">
                    <div className={r.lift >= 0 ? "text-[#3fd99a]" : "text-[#ff6b6b]"}>
                      {r.lift >= 0 ? "▲ +" : "▼ "}
                      {r.lift.toFixed(1)} vs avg
                    </div>
                    <div className="text-xs muted">hook {r.hook_score} · {v.flagged_events.length} flags</div>
                  </div>
                </div>
              </button>
            );
          })}
        </div>

        <div className="mt-5 grid gap-2 sm:grid-cols-5">
          {METRICS.map((m) => {
            const lead = leaderOf(m);
            return (
              <div key={m} className="rounded-xl border border-[var(--border)] bg-white/[0.03] p-3">
                <div className="text-xs muted">
                  {METRIC_STORY[m].icon} {METRIC_LABELS[m]}
                </div>
                <div className="mt-2 space-y-1">
                  {variants.map((v) => (
                    <div key={v.id} className="flex items-center gap-2">
                      <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-white/10">
                        <div className="h-full rounded-full" style={{ width: `${v.summary[m]}%`, background: colorOf(v.id), transition: "width .8s" }} />
                      </div>
                      <span className="w-6 text-right text-[10px] tabular-nums">{Math.round(v.summary[m])}</span>
                    </div>
                  ))}
                </div>
                <div className="mt-2 text-[11px]">
                  👑 <b>{lead.label}</b>
                  {m === "cognitive_load" && <span className="muted"> (lightest)</span>}
                </div>
              </div>
            );
          })}
        </div>

        <button onClick={() => setShowTable((s) => !s)} className="btn-ghost mt-4 px-3 py-1 text-xs">
          {showTable ? "Hide full table" : "Show full table"}
        </button>
        {showTable && (
          <div className="mt-3 overflow-x-auto">
            <table className="w-full text-sm tabular-nums">
              <thead className="text-xs muted">
                <tr>
                  <th className="text-left">Rank</th>
                  <th className="text-left">Cut</th>
                  <th className="text-right">NeuroScore</th>
                  <th className="text-right">Lift</th>
                  <th className="text-right">Hook</th>
                  {METRICS.map((m) => (
                    <th key={m} className="text-right">{METRIC_LABELS[m]}</th>
                  ))}
                  <th className="text-right">Flags</th>
                </tr>
              </thead>
              <tbody>
                {ranking.map((r) => {
                  const v = variants.find((x) => x.id === r.id)!;
                  return (
                    <tr key={r.id} onClick={() => setSelected(r.id)} className="cursor-pointer border-t border-[var(--border)] hover:bg-white/5">
                      <td className="py-2">#{r.rank}</td>
                      <td>
                        <span className="mr-2 inline-block h-0.5 w-4 align-middle" style={{ background: colorOf(r.id) }} />
                        {v.label}
                      </td>
                      <td className="text-right font-semibold">{r.neuro_score}</td>
                      <td className={`text-right ${r.lift >= 0 ? "text-[#3fd99a]" : "text-[#ff6b6b]"}`}>
                        {r.lift >= 0 ? "+" : ""}
                        {r.lift.toFixed(1)}
                      </td>
                      <td className="text-right">{r.hook_score}</td>
                      {METRICS.map((m) => (
                        <td key={m} className="text-right">{v.summary[m]}</td>
                      ))}
                      <td className="text-right">{v.flagged_events.length}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <section className="card p-5">
        <div className="mb-2 flex flex-wrap items-center gap-2">
          <div className="mr-auto">
            <div className="text-[11px] font-semibold uppercase tracking-[0.18em] text-[var(--accent-2)]">Head to head</div>
            <h3 className="text-sm font-medium">{METRIC_LABELS[metric]}: all cuts overlaid</h3>
          </div>
          {METRICS.map((m) => (
            <button
              key={m}
              onClick={() => setMetric(m)}
              className={`rounded-lg px-2 py-1 text-xs transition ${metric === m ? "bg-white/15 text-white" : "muted hover:bg-white/5"}`}
            >
              {METRIC_STORY[m].icon} {METRIC_LABELS[m]}
            </button>
          ))}
        </div>
        <MetricChart
          times={longest.times}
          series={variants.map((v) => ({ key: v.id, label: v.label, color: colorOf(v.id), values: v.metrics[metric] }))}
        />
      </section>

      <div className="flex flex-wrap items-center gap-2 pt-2">
        <h3 className="mr-2 text-lg font-semibold">Deep dive</h3>
        {variants.map((v) => (
          <button
            key={v.id}
            onClick={() => setSelected(v.id)}
            className={`chip transition ${selected === v.id ? "bg-white/15 text-white" : "hover:bg-white/10"}`}
          >
            <span className="h-2 w-2 rounded-full" style={{ background: colorOf(v.id) }} />
            {v.label}
          </button>
        ))}
      </div>
      <ResultsDeck key={sel.id} result={result} variant={sel} videoUrl={videoUrls[sel.id]} />
    </div>
  );
}
