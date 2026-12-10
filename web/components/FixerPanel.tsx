"use client";
import { useEffect, useState } from "react";
import { fmtTime } from "./MetricChart";
import ImpactSimulator, { EVENT_PLAIN } from "./ImpactSimulator";
import { buildDiagnoseRequest } from "@/lib/diagnose";
import { whatIf } from "@/lib/insights";
import { METRIC_SYSTEMS, SYSTEM_BY_ID, type SystemId } from "@/lib/brain";
import { METRIC_LABELS, type AnalysisResult, type DiagnoseResponse, type FixCard, type FlaggedEvent, type Variant } from "@/lib/types";

const SEVERITY: Record<FlaggedEvent["severity"], { icon: string; label: string; cls: string }> = {
  high: { icon: "▲", label: "High", cls: "text-[#eb6263] border-[#eb6263]/40" },
  medium: { icon: "◆", label: "Medium", cls: "text-[#d28e05] border-[#d28e05]/40" },
  low: { icon: "●", label: "Low", cls: "text-[#9c9c9c] border-[#9c9c9c]/40" },
};


function CopyButton({ text }: { text: string }) {
  const [done, setDone] = useState(false);
  return (
    <button
      onClick={async () => {
        await navigator.clipboard.writeText(text);
        setDone(true);
        setTimeout(() => setDone(false), 1500);
      }}
      className="rounded border border-[var(--border)] px-2 py-0.5 text-xs muted hover:text-white"
    >
      {done ? "Copied" : "Copy"}
    </button>
  );
}

export default function FixerPanel({
  result,
  variant,
  onJump,
  onSystem,
}: {
  result: AnalysisResult;
  variant: Variant;
  onJump: (t: number) => void;
  onSystem?: (id: SystemId) => void;
}) {
  const [cards, setCards] = useState<Record<string, FixCard>>({});
  const [provider, setProvider] = useState<string>("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    setCards({});
    setProvider("");
    setError("");
  }, [variant]);

  const events = variant.flagged_events;

  async function generate() {
    setLoading(true);
    setError("");
    try {
      const res = await fetch("/api/diagnose", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(buildDiagnoseRequest(result, variant)),
      });
      const body = (await res.json()) as DiagnoseResponse & { error?: string };
      if (!res.ok) throw new Error(body.error || `HTTP ${res.status}`);
      setCards(Object.fromEntries(body.cards.map((c) => [c.event_id, c])));
      setProvider(body.provider);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setLoading(false);
    }
  }

  return (
    <section className="card fade-up space-y-4 p-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <div className="text-[11px] font-semibold uppercase tracking-[0.18em] text-[var(--accent-2)]">Edit fixer</div>
          <h3 className="text-lg font-semibold">
            {events.length ? `${events.length} moment${events.length > 1 ? "s" : ""} to fix in ${variant.label}` : `${variant.label}: nothing to fix 🎉`}
          </h3>
          <p className="text-xs muted">
            {events.length
              ? "Generate fixes to get an exact cut instruction and a rewritten line for each one. Only the timestamps and 3 transcript lines are sent to the AI."
              : "No problem moments detected. Nice cut."}
          </p>
        </div>
        {events.length > 0 && (
          <button
            onClick={generate}
            disabled={loading}
            className="btn-primary px-4 py-2 text-sm"
          >
            {loading ? "✍️ Writing fixes…" : Object.keys(cards).length ? "↻ Regenerate fixes" : "✨ Generate fixes"}
          </button>
        )}
      </div>
      <ImpactSimulator key={variant.id} variant={variant} />
      {error && <p className="mb-2 text-sm text-[#eb6263]">Could not generate fixes: {error}</p>}
      {provider && (
        <p className="mb-2 text-xs muted">
          {provider === "rules" ? "Rule-based suggestions (no AI key configured or AI quota exhausted)." : `Written by ${provider}.`}
        </p>
      )}
      <ol className="grid gap-3 xl:grid-cols-2">
        {events.map((e) => {
          const c = cards[e.id];
          const sev = SEVERITY[e.severity];
          const plain = EVENT_PLAIN[e.type];
          const gain = whatIf(variant, [e]).gain;
          return (
            <li key={e.id} className="rounded-2xl border border-[var(--border)] bg-white/[0.03] p-4 transition hover:border-[var(--accent)]/40">
              <div className="flex flex-wrap items-center gap-2">
                <button
                  onClick={() => onJump(e.start_s)}
                  className="rounded-lg bg-black/40 px-2 py-1 font-mono text-xs hover:bg-black/70"
                  title="Jump video to this moment"
                >
                  ▶ {fmtTime(e.start_s)}–{fmtTime(e.end_s)}
                </button>
                <span className={`rounded border px-1.5 py-0.5 text-xs ${sev.cls}`}>
                  {sev.icon} {sev.label}
                </span>
                <span className="text-sm font-semibold">
                  {plain.emoji} {c?.title ?? plain.name}
                </span>
                <span className="ml-auto text-xs muted">
                  {METRIC_LABELS[e.metric]} {Math.round(e.value)} vs {Math.round(e.baseline)} nearby
                </span>
              </div>
              <p className="mt-2 text-sm muted">{plain.plain}</p>
              <div className="mt-2 flex flex-wrap items-center gap-1.5 text-xs">
                <span className="muted">Brain systems involved:</span>
                {METRIC_SYSTEMS[e.metric].map((id) => (
                  <button key={id} className="chip hover:bg-white/10" onClick={() => onSystem?.(id)}>
                    {SYSTEM_BY_ID[id].emoji} {SYSTEM_BY_ID[id].name}
                  </button>
                ))}
                {gain > 0 && <span className="chip ml-auto text-[#3fd99a]">Fixing this: about +{gain} NeuroScore</span>}
              </div>
              {e.transcript_context.length > 0 && (
                <blockquote className="mt-2 border-l-2 border-[var(--border)] pl-3 text-xs italic muted">
                  {e.transcript_context.join(" / ")}
                </blockquote>
              )}
              {c && (
                <div className="mt-3 space-y-2 text-sm">
                  {c.diagnosis && <p>{c.diagnosis}</p>}
                  <div>
                    <div className="text-xs uppercase tracking-wide muted">Cut instruction</div>
                    <p>{c.cut_instruction}</p>
                  </div>
                  {c.script_rewrite && (
                    <div>
                      <div className="flex items-center gap-2 text-xs uppercase tracking-wide muted">
                        Script rewrite <span className="normal-case">(~{c.target_words} words to keep timing)</span>
                        <CopyButton text={c.script_rewrite} />
                      </div>
                      <p className="font-medium">{c.script_rewrite}</p>
                    </div>
                  )}
                </div>
              )}
            </li>
          );
        })}
      </ol>
    </section>
  );
}
