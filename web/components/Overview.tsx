"use client";
import { useMemo, useState } from "react";
import { ArrowUpRight, CircleCheck, Download, FileJson, FileSpreadsheet, Image as ImageIcon, Info, TriangleAlert } from "lucide-react";
import { Sparkline } from "./kit";
import { editStats, findings, fmt, keyMoments, languageName, rating, TYPICAL_SCORE } from "@/lib/insights";
import { METRIC_COLORS, METRIC_STORY } from "@/lib/brain";
import { download, exportJSON, renderShareCard, slug, toCSV } from "@/lib/shareCard";
import { METRICS, METRIC_HELP, METRIC_LABELS, type AnalysisResult, type Variant } from "@/lib/types";

const FIND_ICON = {
  risk: { Icon: TriangleAlert, color: "var(--status-medium)", label: "Risk" },
  strength: { Icon: CircleCheck, color: "var(--status-good)", label: "Strength" },
  info: { Icon: Info, color: "var(--text-secondary)", label: "Note" },
} as const;

function ExportMenu({ result, variant }: { result: AnalysisResult; variant: Variant }) {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  return (
    <div className="relative">
      <button className="btn btn-sm" onClick={() => setOpen((o) => !o)} aria-expanded={open}>
        <Download size={14} /> Export
      </button>
      {open && (
        <div
          className="absolute right-0 z-30 mt-1 w-52 overflow-hidden rounded-lg border border-[var(--border-strong)] bg-[var(--panel-2)] p-1 text-[13px] shadow-2xl"
          onMouseLeave={() => setOpen(false)}
        >
          <button
            className="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left hover:bg-[var(--panel-3)]"
            disabled={busy}
            onClick={async () => {
              setBusy(true);
              try {
                download(`neurocut-${slug(variant.label)}.png`, await renderShareCard(variant, result.engine));
              } finally {
                setBusy(false);
                setOpen(false);
              }
            }}
          >
            <ImageIcon size={14} /> Summary image (PNG)
          </button>
          <button
            className="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left hover:bg-[var(--panel-3)]"
            onClick={() => {
              download(`neurocut-${slug(variant.label)}.csv`, toCSV(variant), "text/csv");
              setOpen(false);
            }}
          >
            <FileSpreadsheet size={14} /> Timeline data (CSV)
          </button>
          <button
            className="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left hover:bg-[var(--panel-3)]"
            onClick={() => {
              exportJSON(result, variant);
              setOpen(false);
            }}
          >
            <FileJson size={14} /> Full result (JSON)
          </button>
        </div>
      )}
    </div>
  );
}

export default function Overview({
  result,
  variant,
  onJump,
}: {
  result: AnalysisResult;
  variant: Variant;
  onJump: (t: number) => void;
}) {
  const s = variant.summary;
  const r = rating(s.neuro_score);
  const st = useMemo(() => editStats(variant), [variant]);
  const fs = useMemo(() => findings(variant), [variant]);
  const [peak, dip] = useMemo(() => keyMoments(variant), [variant]);
  const delta = s.neuro_score - TYPICAL_SCORE;

  return (
    <section className="panel fade-in">
      <div className="flex flex-wrap items-center gap-3 border-b border-[var(--border)] px-4 py-3">
        <div className="mr-auto min-w-0">
          <div className="eyebrow">Overview</div>
          <h2 className="truncate text-lg font-semibold tracking-tight">{variant.label}</h2>
        </div>
        <span className="tag num">{fmt(variant.duration_s)}</span>
        {variant.truncated && <span className="tag">Trimmed to first 90 s</span>}
        {variant.speech?.language && (
          <span className="tag" title={`Detected by the speech recogniser (${Math.round(variant.speech.language.p * 100)}% sure)`}>
            Speech: {languageName(variant.speech.language.code)}
          </span>
        )}
        <ExportMenu result={result} variant={variant} />
      </div>

      <div className="grid gap-px bg-[var(--border)] sm:grid-cols-2 lg:grid-cols-7">
        <div className="bg-[var(--panel)] p-4 lg:col-span-2">
          <div className="text-[13px] muted">NeuroScore</div>
          <div className="mt-1 flex items-baseline gap-2">
            <span className="num text-4xl font-semibold tracking-tight">{s.neuro_score.toFixed(1)}</span>
            <span className="num text-[13px]" style={{ color: delta >= 0 ? "var(--status-good)" : "var(--status-medium)" }}>
              {delta >= 0 ? "+" : ""}
              {delta.toFixed(1)} vs typical
            </span>
          </div>
          <div className="mt-1 flex items-center gap-1.5 text-[13px]">
            <span className="h-2 w-2 rounded-full" style={{ background: r.color }} />
            <span>{r.label}</span>
            <span className="subtle">· Hook {Math.round(s.hook_score)}</span>
          </div>
        </div>
        {METRICS.map((m) => (
          <div key={m} className="bg-[var(--panel)] p-4" title={METRIC_HELP[m]}>
            <div className="flex items-center gap-1.5 text-[13px] muted">
              <span className="h-2 w-2 rounded-sm" style={{ background: METRIC_COLORS[m] }} />
              <span className="truncate">{METRIC_LABELS[m]}</span>
            </div>
            <div className="num mt-1 text-2xl font-semibold">{Math.round(s[m])}</div>
            <div className="mt-1">
              <Sparkline values={variant.metrics[m]} color={METRIC_COLORS[m]} width={110} height={24} />
            </div>
          </div>
        ))}
      </div>

      <div className="grid gap-px border-t border-[var(--border)] bg-[var(--border)] lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
        <div className="bg-[var(--panel)] p-4">
          <div className="eyebrow mb-2">Key findings</div>
          <ul className="divide-y divide-[var(--border)]">
            {fs.map((f) => {
              const k = FIND_ICON[f.kind];
              return (
                <li key={f.title} className="flex gap-3 py-2.5">
                  <k.Icon size={16} className="mt-0.5 shrink-0" style={{ color: k.color }} aria-label={k.label} />
                  <div className="min-w-0 flex-1">
                    <div className="text-[14px] font-medium">{f.title}</div>
                    <p className="text-[13px] muted">{f.detail}</p>
                  </div>
                  {f.t != null && (
                    <button className="btn btn-quiet btn-sm num shrink-0" onClick={() => onJump(f.t!)}>
                      {fmt(f.t)} <ArrowUpRight size={12} />
                    </button>
                  )}
                </li>
              );
            })}
          </ul>
        </div>
        <div className="bg-[var(--panel)] p-4">
          <div className="eyebrow mb-2">Editing rhythm</div>
          <dl className="grid grid-cols-2 gap-x-4 gap-y-3 text-[13px]">
            {[
              ["Shots", st.hasScene ? String(st.shots) : "–"],
              ["Average shot", st.hasScene ? `${st.avgShotS} s` : "–"],
              ["Cuts per minute", st.hasScene ? String(st.cutsPerMin) : "–"],
              ["Speech pace", st.wordsPerMin ? `${st.wordsPerMin} wpm` : "No speech"],
            ].map(([k, val]) => (
              <div key={k}>
                <dt className="subtle">{k}</dt>
                <dd className="num text-[15px] font-medium">{val}</dd>
              </div>
            ))}
            <div>
              <dt className="subtle">Peak attention</dt>
              <dd>
                <button className="num text-[15px] font-medium underline decoration-[var(--border-strong)] underline-offset-4 hover:decoration-current" onClick={() => onJump(peak.t)}>
                  {Math.round(peak.value)} at {fmt(peak.t)}
                </button>
              </dd>
            </div>
            <div>
              <dt className="subtle">Lowest attention</dt>
              <dd>
                <button className="num text-[15px] font-medium underline decoration-[var(--border-strong)] underline-offset-4 hover:decoration-current" onClick={() => onJump(dip.t)}>
                  {Math.round(dip.value)} at {fmt(dip.t)}
                </button>
              </dd>
            </div>
          </dl>
          <p className="mt-3 text-[12px] subtle">{METRIC_STORY.attention.what} 50 is typical for this engine.</p>
        </div>
      </div>
    </section>
  );
}
