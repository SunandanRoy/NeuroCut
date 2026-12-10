"use client";
import { useState } from "react";
import MetricChart from "./MetricChart";
import TimelinePlayer, { type SeekRequest } from "./TimelinePlayer";
import FixerPanel from "./FixerPanel";
import { METRICS, METRIC_LABELS, type AnalysisResult, type MetricKey } from "@/lib/types";

// Variant identity colours: fixed categorical slots 1-3 (never by rank).
export const VARIANT_COLORS = ["var(--series-1)", "var(--series-2)", "var(--series-3)"];

export default function TournamentView({
  result,
  videoUrls = {},
}: {
  result: AnalysisResult;
  videoUrls?: Record<string, string>;
}) {
  const [metric, setMetric] = useState<MetricKey>("attention");
  const [selected, setSelected] = useState(result.winner ?? result.variants[0].id);
  const [seek, setSeek] = useState<SeekRequest | null>(null);
  const variants = result.variants;
  const longest = variants.reduce((a, b) => (a.times.length >= b.times.length ? a : b));
  const colorOf = (id: string) => VARIANT_COLORS[variants.findIndex((v) => v.id === id)];
  const sel = variants.find((v) => v.id === selected) ?? variants[0];
  const winner = variants.find((v) => v.id === result.winner);

  return (
    <div className="space-y-4">
      {winner && (
        <div className="card flex flex-wrap items-center gap-3 border-[var(--accent)]/50 p-4">
          <span className="rounded-full bg-[var(--accent)] px-3 py-1 text-sm font-semibold text-black">🏆 Winner</span>
          <span className="text-lg font-semibold">{winner.label}</span>
          <span className="muted text-sm">
            +{result.ranking![0].lift.toFixed(1)} NeuroScore above the average cut · hook {winner.summary.hook_score}
          </span>
        </div>
      )}

      <div className="card overflow-x-auto p-4">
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
            {result.ranking!.map((r) => {
              const v = variants.find((x) => x.id === r.id)!;
              return (
                <tr
                  key={r.id}
                  onClick={() => setSelected(r.id)}
                  className={`cursor-pointer border-t border-[var(--border)] hover:bg-[var(--surface-2)] ${selected === r.id ? "bg-[var(--surface-2)]" : ""}`}
                >
                  <td className="py-2">#{r.rank}</td>
                  <td>
                    <span className="mr-2 inline-block h-0.5 w-4 align-middle" style={{ background: colorOf(r.id) }} />
                    {v.label}
                  </td>
                  <td className="text-right font-semibold">{r.neuro_score}</td>
                  <td className={`text-right ${r.lift >= 0 ? "text-[#0aac23]" : "text-[#eb6263]"}`}>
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
        <p className="mt-2 text-xs muted">
          Scores are relative: all cuts share one pooled baseline, so differences between cuts matter more than absolute values.
        </p>
      </div>

      <div className="card p-4">
        <div className="mb-2 flex flex-wrap items-center gap-2">
          <h3 className="mr-auto text-sm font-medium">{METRIC_LABELS[metric]}: all cuts overlaid</h3>
          {METRICS.map((m) => (
            <button
              key={m}
              onClick={() => setMetric(m)}
              className={`rounded-md px-2 py-1 text-xs ${metric === m ? "bg-[var(--surface-2)] text-white" : "muted"}`}
            >
              {METRIC_LABELS[m]}
            </button>
          ))}
        </div>
        <MetricChart
          times={longest.times}
          series={variants.map((v) => ({ key: v.id, label: v.label, color: colorOf(v.id), values: v.metrics[metric] }))}
        />
      </div>

      <h3 className="pt-2 text-sm font-medium">
        Deep dive: <span style={{ color: colorOf(sel.id) }}>{sel.label}</span>{" "}
        <span className="muted">(click a row above to switch)</span>
      </h3>
      <TimelinePlayer key={sel.id} variant={sel} videoUrl={videoUrls[sel.id]} seek={seek} />
      <FixerPanel result={result} variant={sel} onJump={(t) => setSeek({ t, nonce: Date.now() })} />
    </div>
  );
}
