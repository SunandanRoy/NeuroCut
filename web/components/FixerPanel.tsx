"use client";
import { useEffect, useMemo, useState } from "react";
import { ArrowUpRight, Check, Copy, LoaderCircle, Sparkles } from "lucide-react";
import ImpactSimulator from "./ImpactSimulator";
import { PanelHeader, SeverityBadge } from "./kit";
import { buildDiagnoseRequest } from "@/lib/diagnose";
import { fmt, whatIf } from "@/lib/insights";
import { METRIC_SYSTEMS, SYSTEM_BY_ID, type SystemId } from "@/lib/brain";
import { EVENT_INFO } from "@/lib/events";
import { METRIC_LABELS, type AnalysisResult, type DiagnoseResponse, type FixCard, type Variant } from "@/lib/types";

function CopyButton({ text }: { text: string }) {
  const [done, setDone] = useState(false);
  return (
    <button
      onClick={async () => {
        await navigator.clipboard.writeText(text);
        setDone(true);
        setTimeout(() => setDone(false), 1500);
      }}
      className="btn btn-quiet btn-sm"
      aria-label="Copy rewrite"
    >
      {done ? <Check size={13} /> : <Copy size={13} />}
      {done ? "Copied" : "Copy"}
    </button>
  );
}

const SEV_ORDER = { high: 0, medium: 1, low: 2 } as const;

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

  const events = useMemo(
    () => [...variant.flagged_events].sort((a, b) => SEV_ORDER[a.severity] - SEV_ORDER[b.severity] || a.start_s - b.start_s),
    [variant],
  );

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

  const has = Object.keys(cards).length > 0;
  return (
    <section className="panel">
      <PanelHeader
        eyebrow="Fixes"
        title={events.length ? `${events.length} moment${events.length > 1 ? "s" : ""} to improve` : "Nothing flagged"}
        sub={
          events.length
            ? "Generate an exact cut instruction and a rewritten line for each moment. Only timestamps and up to 3 transcript lines are sent to the AI."
            : "No moments moved far enough from the surrounding footage to flag."
        }
        right={
          events.length > 0 && (
            <button onClick={generate} disabled={loading} className="btn btn-primary">
              {loading ? <LoaderCircle size={14} className="animate-spin" /> : <Sparkles size={14} />}
              {loading ? "Writing fixes" : has ? "Regenerate" : "Generate fixes"}
            </button>
          )
        }
      />
      {events.length > 0 && (
        <div className="space-y-4 p-4">
          <ImpactSimulator key={variant.id} variant={variant} />
          {error && <p className="text-[13px] text-[var(--status-high)]">Could not generate fixes: {error}</p>}
          {provider && (
            <p className="text-[12px] subtle">
              {provider === "rules" ? "Rule-based suggestions (no AI key configured, or AI quota used up)." : `Written by ${provider}.`}
            </p>
          )}
          <ol className="grid gap-3 lg:grid-cols-2">
            {events.map((e) => {
              const c = cards[e.id];
              const info = EVENT_INFO[e.type];
              const gain = whatIf(variant, [e]).gain;
              return (
                <li key={e.id} className="inset flex flex-col p-4">
                  <div className="flex flex-wrap items-center gap-2">
                    <SeverityBadge severity={e.severity} />
                    <span className="text-[14px] font-medium">{c?.title ?? info.name}</span>
                    <button className="btn btn-quiet btn-sm num ml-auto" onClick={() => onJump(e.start_s)} title="Jump to this moment">
                      {fmt(e.start_s)}–{fmt(e.end_s)} <ArrowUpRight size={12} />
                    </button>
                  </div>
                  <p className="mt-2 text-[13px] muted">{c?.diagnosis || info.plain}</p>
                  <div className="mt-2 flex flex-wrap items-center gap-1.5 text-[12px]">
                    <span className="tag num">
                      {METRIC_LABELS[e.metric]} {Math.round(e.value)} vs {Math.round(e.baseline)} nearby
                    </span>
                    {METRIC_SYSTEMS[e.metric].map((id) => (
                      <button key={id} className="tag hover:text-[var(--text-primary)]" onClick={() => onSystem?.(id)}>
                        {SYSTEM_BY_ID[id].name}
                      </button>
                    ))}
                    {gain > 0 && <span className="tag num" style={{ color: "var(--status-good)" }}>+{gain} if fixed</span>}
                  </div>
                  {e.transcript_context.length > 0 && (
                    <blockquote className="mt-3 border-l-2 border-[var(--border-strong)] pl-3 text-[12px] italic subtle">
                      {e.transcript_context.join(" / ")}
                    </blockquote>
                  )}
                  {c && (
                    <div className="mt-3 space-y-3 border-t border-[var(--border)] pt-3 text-[13px]">
                      <div>
                        <div className="eyebrow mb-0.5">Cut instruction</div>
                        <p>{c.cut_instruction}</p>
                      </div>
                      {c.script_rewrite && (
                        <div>
                          <div className="flex items-center justify-between">
                            <div className="eyebrow">Rewrite · about {c.target_words} words to keep timing</div>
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
        </div>
      )}
    </section>
  );
}
