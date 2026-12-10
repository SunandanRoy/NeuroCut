"use client";
import { useState } from "react";
import { Trophy } from "lucide-react";
import MetricChart from "./MetricChart";
import ResultsDeck from "./ResultsDeck";
import { PanelHeader, Seg } from "./kit";
import { rating } from "@/lib/insights";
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
  const variants = result.variants;
  const ranking = result.ranking ?? [];
  const longest = variants.reduce((a, b) => (a.times.length >= b.times.length ? a : b));
  const colorOf = (id: string) => VARIANT_COLORS[variants.findIndex((v) => v.id === id)];
  const sel = variants.find((v) => v.id === selected) ?? variants[0];
  const winner = variants.find((v) => v.id === result.winner);
  const lead = (m: MetricKey) =>
    variants.reduce((a, b) => ((m === "cognitive_load" ? b.summary[m] < a.summary[m] : b.summary[m] > a.summary[m]) ? b : a)).id;
  const spread = ranking.length > 1 ? ranking[0].neuro_score - ranking[ranking.length - 1].neuro_score : 0;

  return (
    <div className="space-y-4">
      <section className="panel fade-in">
        <PanelHeader
          eyebrow="Comparison"
          title={
            winner ? (
              <span className="inline-flex items-center gap-2">
                <Trophy size={16} className="text-[var(--status-medium)]" /> {winner.label} performs best
              </span>
            ) : (
              "Results"
            )
          }
          sub={`All cuts are scored against one pooled baseline, so the differences matter more than absolute values. Spread between first and last: ${spread.toFixed(1)} points.`}
        />
        <div className="overflow-x-auto">
          <table className="w-full min-w-[760px] text-[13px]">
            <thead>
              <tr className="border-b border-[var(--border)] text-left text-[12px] subtle">
                <th className="px-4 py-2 font-medium">Rank</th>
                <th className="py-2 font-medium">Cut</th>
                <th className="py-2 text-right font-medium">NeuroScore</th>
                <th className="py-2 text-right font-medium">vs avg</th>
                <th className="py-2 text-right font-medium">Hook</th>
                {METRICS.map((m) => (
                  <th key={m} className="py-2 text-right font-medium">{METRIC_LABELS[m]}</th>
                ))}
                <th className="px-4 py-2 text-right font-medium">Flags</th>
              </tr>
            </thead>
            <tbody>
              {ranking.map((r) => {
                const v = variants.find((x) => x.id === r.id)!;
                const rt = rating(r.neuro_score);
                return (
                  <tr
                    key={r.id}
                    onClick={() => setSelected(r.id)}
                    className={`num cursor-pointer border-b border-[var(--border)] last:border-b-0 transition ${
                      selected === r.id ? "bg-[var(--panel-2)]" : "hover:bg-[var(--panel-2)]/60"
                    }`}
                  >
                    <td className="px-4 py-3 subtle">{r.rank}</td>
                    <td className="py-3">
                      <div className="flex items-center gap-2">
                        <span className="h-2.5 w-2.5 rounded-sm" style={{ background: colorOf(r.id) }} />
                        <span className="font-medium">{v.label}</span>
                        <span className="text-[11px]" style={{ color: rt.color }}>{rt.label}</span>
                      </div>
                    </td>
                    <td className="py-3 text-right text-[15px] font-semibold">{r.neuro_score.toFixed(1)}</td>
                    <td className="py-3 text-right" style={{ color: r.lift >= 0 ? "var(--status-good)" : "var(--status-medium)" }}>
                      {r.lift >= 0 ? "+" : ""}
                      {r.lift.toFixed(1)}
                    </td>
                    <td className="py-3 text-right">{Math.round(r.hook_score)}</td>
                    {METRICS.map((m) => (
                      <td key={m} className="py-3 text-right">
                        <span className={lead(m) === r.id ? "font-semibold" : "muted"}>{Math.round(v.summary[m])}</span>
                        {lead(m) === r.id && <span className="ml-1 text-[10px] subtle">best</span>}
                      </td>
                    ))}
                    <td className="px-4 py-3 text-right">{v.flagged_events.length}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        <p className="border-t border-[var(--border)] px-4 py-2 text-[12px] subtle">
          "best" marks the leading cut for each signal (lowest for cognitive load). Click a row to open that cut below.
        </p>
      </section>

      <section className="panel">
        <PanelHeader
          eyebrow="Head to head"
          title={`${METRIC_LABELS[metric]} across cuts`}
          right={
            <Seg
              label="Signal"
              value={metric}
              onChange={setMetric}
              options={METRICS.map((m) => ({ id: m, label: METRIC_LABELS[m] }))}
            />
          }
        />
        <div className="p-4">
          <MetricChart
            times={longest.times}
            series={variants.map((v) => ({ key: v.id, label: v.label, color: colorOf(v.id), values: v.metrics[metric] }))}
            height={260}
          />
        </div>
      </section>

      <div className="flex flex-wrap items-center gap-3 pt-2">
        <h3 className="text-[15px] font-semibold">Detailed view</h3>
        <div className="seg" role="tablist">
          {variants.map((v) => (
            <button key={v.id} role="tab" aria-selected={selected === v.id} onClick={() => setSelected(v.id)} className="inline-flex items-center gap-1.5">
              <span className="h-2 w-2 rounded-sm" style={{ background: colorOf(v.id) }} />
              {v.label}
            </button>
          ))}
        </div>
      </div>
      <ResultsDeck key={sel.id} result={result} variant={sel} videoUrl={videoUrls[sel.id]} />
    </div>
  );
}
