"use client";
import { useMemo, useRef, useState } from "react";
import { Activity, AudioLines, EarOff, Flag, Layers, ScanEye, Scissors } from "lucide-react";
import MetricChart, { type Series } from "./MetricChart";
import { PanelHeader, SEVERITY } from "./kit";
import { driverTrack, fmt, objectRuns } from "@/lib/insights";
import { METRIC_COLORS } from "@/lib/brain";
import { EVENT_INFO } from "@/lib/events";
import { METRICS, METRIC_LABELS, type MetricKey, type Variant } from "@/lib/types";

const LABEL_W = 132;

/** Editor-style multi-track view: shots, on-screen objects, speech,
 *  attention and flagged moments on one time axis, plus the metric chart. */
export default function TrackTimeline({
  variant,
  time,
  onSeek,
  isNeural,
}: {
  variant: Variant;
  time: number;
  onSeek: (t: number) => void;
  isNeural: boolean;
}) {
  const dur = Math.max(variant.duration_s, 0.1);
  const pct = (t: number) => `${(Math.max(0, Math.min(t, dur)) / dur) * 100}%`;
  const [hover, setHover] = useState<number | null>(null);
  const [shown, setShown] = useState<Set<MetricKey>>(new Set(METRICS));
  const lane = useRef<HTMLDivElement>(null);
  const cuts = variant.scene?.cuts ?? [];
  const shots = useMemo(() => {
    const b = [0, ...cuts.filter((c) => c > 0.2 && c < dur - 0.2), dur];
    return b.slice(0, -1).map((s, i) => ({ start: s, end: b[i + 1], n: i + 1 }));
  }, [cuts, dur]);
  const runs = useMemo(() => objectRuns(variant), [variant]);
  const picture = useMemo(() => driverTrack(variant), [variant]);
  const unclear = variant.speech?.unclear ?? [];
  const lines = useMemo(() => {
    const out: { start: number; end: number; text: string }[] = [];
    for (const w of variant.transcript) {
      const last = out[out.length - 1];
      if (last && w.start - last.end < 0.6 && last.text.split(" ").length < 9 && !/[.!?]$/.test(last.text)) {
        last.end = w.end;
        last.text += ` ${w.text}`;
      } else out.push({ start: w.start, end: w.end, text: w.text });
    }
    return out;
  }, [variant]);
  const ticks = useMemo(() => {
    const step = dur > 60 ? 10 : 5;
    return Array.from({ length: Math.floor(dur / step) + 1 }, (_, i) => i * step);
  }, [dur]);

  const fromEvent = (e: React.MouseEvent) => {
    const r = lane.current!.getBoundingClientRect();
    return Math.max(0, Math.min(dur, ((e.clientX - r.left) / r.width) * dur));
  };

  const Row = ({ icon: Icon, label, children, h = 28 }: { icon: typeof Scissors; label: string; children: React.ReactNode; h?: number }) => (
    <div className="flex border-b border-[var(--border)] last:border-b-0">
      <div className="flex shrink-0 items-center gap-1.5 whitespace-nowrap border-r border-[var(--border)] px-3 text-[12px] muted" style={{ width: LABEL_W }}>
        <Icon size={13} className="subtle" />
        {label}
      </div>
      <div className="relative flex-1" style={{ height: h }}>
        {children}
      </div>
    </div>
  );

  const series: Series[] = METRICS.filter((m) => shown.has(m)).map((m) => ({
    key: m,
    label: METRIC_LABELS[m],
    color: METRIC_COLORS[m],
    values: variant.metrics[m],
    dashed: m === "cognitive_load",
  }));

  return (
    <section className="panel">
      <PanelHeader
        eyebrow="Timeline"
        title="Second by second"
        sub="What is on screen, what is said and how the predicted response moves. Click anywhere to jump."
      />
      <div className="overflow-x-auto">
        <div className="min-w-[640px]">
          {/* Ruler */}
          <div className="flex border-b border-[var(--border)]">
            <div className="shrink-0 border-r border-[var(--border)]" style={{ width: LABEL_W }} />
            <div className="relative h-6 flex-1 text-[10px] subtle">
              {ticks.map((t) => (
                <span key={t} className="num absolute top-1 -translate-x-1/2" style={{ left: pct(t) }}>
                  {fmt(t)}
                </span>
              ))}
            </div>
          </div>

          <div className="relative">
            <Row icon={Scissors} label="Shots">
              {shots.map((s) => (
                <div
                  key={s.n}
                  className="absolute inset-y-1 overflow-hidden rounded-[4px] border border-[var(--border-strong)] px-1.5 text-[11px] leading-[18px] subtle"
                  style={{ left: pct(s.start), width: `calc(${pct(s.end - s.start)} - 2px)`, background: s.n % 2 ? "var(--panel-2)" : "var(--panel-3)" }}
                  title={`Shot ${s.n}: ${fmt(s.start)}–${fmt(s.end)}`}
                >
                  {s.n}
                </div>
              ))}
              {!variant.scene && <span className="absolute inset-0 flex items-center px-2 text-[11px] subtle">Shot detection not available for this result</span>}
            </Row>

            <Row icon={ScanEye} label="On screen">
              {runs.map((r, i) => (
                <div
                  key={i}
                  className="absolute inset-y-1 overflow-hidden whitespace-nowrap rounded-[4px] px-1.5 text-[11px] capitalize leading-[18px]"
                  style={{
                    left: pct(r.start),
                    width: `calc(${pct(r.end - r.start)} - 2px)`,
                    background: `color-mix(in oklab, var(--accent) ${Math.round(12 + r.p * 30)}%, var(--panel-2))`,
                  }}
                  title={`${r.name} · ${Math.round(r.p * 100)}% · ${fmt(r.start)}–${fmt(r.end)}`}
                >
                  {r.name}
                </div>
              ))}
              {!runs.length && (
                <span className="absolute inset-0 flex items-center px-2 text-[11px] subtle">
                  {isNeural ? "No confident object labels" : "Object recognition runs with the neural engine"}
                </span>
              )}
            </Row>

            <Row icon={AudioLines} label="Speech">
              {lines.map((l, i) => (
                <div
                  key={i}
                  className="absolute inset-y-1 overflow-hidden whitespace-nowrap rounded-[4px] bg-[var(--panel-2)] px-1.5 text-[11px] leading-[18px] muted"
                  style={{ left: pct(l.start), width: `calc(${pct(Math.max(l.end - l.start, 0.3))} - 2px)` }}
                  title={`${fmt(l.start)} ${l.text}`}
                >
                  {l.text}
                </div>
              ))}
              {!lines.length && <span className="absolute inset-0 flex items-center px-2 text-[11px] subtle">No speech detected</span>}
            </Row>

            {unclear.length > 0 && (
              <Row icon={EarOff} label="Hard to catch" h={24}>
                {unclear.map((u, i) => (
                  <button
                    key={i}
                    onClick={() => onSeek(u.start)}
                    className="absolute inset-y-1 z-10 flex items-center gap-1 overflow-hidden whitespace-nowrap rounded-[4px] px-1 text-[11px]"
                    style={{
                      left: pct(u.start),
                      minWidth: 14,
                      width: `calc(${pct(Math.max(u.end - u.start, 0.4))} - 2px)`,
                      background: "color-mix(in oklab, var(--status-medium) 16%, transparent)",
                      border: "1px solid color-mix(in oklab, var(--status-medium) 45%, transparent)",
                      color: "var(--status-medium)",
                    }}
                    title={`Hard to catch · “${u.text}” · recogniser confidence ${Math.round(u.p * 100)}% · ${fmt(u.start)}`}
                  >
                    <EarOff size={10} className="shrink-0" />
                    <span className="truncate">{u.text}</span>
                  </button>
                ))}
              </Row>
            )}

            <Row icon={Layers} label="Picture / sound" h={36}>
              {picture ? (
                <div
                  className="absolute inset-y-1 inset-x-0 flex overflow-hidden rounded-[4px]"
                  title="Top band = share of the predicted response driven by the picture; bottom = by the sound. Measured by removing each input."
                >
                  <div className="pointer-events-none absolute inset-x-0 top-1/2 h-px bg-black/40" />
                  {picture.map((p, i) => (
                    <div key={i} className="flex h-full flex-1 flex-col">
                      <div style={{ height: `${p}%`, background: "var(--picture)" }} />
                      <div className="flex-1" style={{ background: "var(--sound)" }} />
                    </div>
                  ))}
                </div>
              ) : (
                <span className="absolute inset-0 flex items-center px-2 text-[11px] subtle">
                  {isNeural ? "Picture and sound contribute evenly throughout" : "Runs with the neural engine"}
                </span>
              )}
            </Row>

            <Row icon={Activity} label="Attention" h={22}>
              <div className="absolute inset-y-1 inset-x-0 flex overflow-hidden rounded-[4px]">
                {variant.metrics.attention.map((a, i) => (
                  <div
                    key={i}
                    className="h-full flex-1"
                    style={{ background: `color-mix(in oklab, var(--series-1) ${Math.round(Math.max(0, Math.min(100, (a - 20) * 1.4)))}%, var(--panel-2))` }}
                  />
                ))}
              </div>
            </Row>

            <Row icon={Flag} label="Flags">
              {variant.flagged_events.map((e) => {
                const s = SEVERITY[e.severity];
                return (
                  <button
                    key={e.id}
                    onClick={() => onSeek(e.start_s)}
                    className="absolute inset-y-1 flex items-center gap-1 overflow-hidden whitespace-nowrap rounded-[4px] px-1 text-[11px]"
                    style={{
                      left: pct(e.start_s),
                      width: `calc(${pct(Math.max(e.end_s - e.start_s, 1))} - 2px)`,
                      background: `color-mix(in oklab, ${s.color} 18%, transparent)`,
                      border: `1px solid color-mix(in oklab, ${s.color} 50%, transparent)`,
                      color: s.color,
                    }}
                    title={`${EVENT_INFO[e.type].name} · ${s.label} · ${fmt(e.start_s)}–${fmt(e.end_s)}`}
                  >
                    <s.Icon size={11} className="shrink-0" />
                    <span className="truncate">{EVENT_INFO[e.type].name}</span>
                  </button>
                );
              })}
            </Row>

            {/* Interaction layer + playhead over the lanes */}
            <div className="pointer-events-none absolute inset-y-0 right-0" style={{ left: LABEL_W }}>
              <div
                ref={lane}
                className="pointer-events-auto absolute inset-0"
                style={{ zIndex: 0 }}
                onMouseMove={(e) => setHover(fromEvent(e))}
                onMouseLeave={() => setHover(null)}
                onClick={(e) => onSeek(fromEvent(e))}
              />
              {hover != null && (
                <div className="absolute inset-y-0 w-px bg-white/25" style={{ left: pct(hover) }}>
                  <span className="num absolute -top-5 -translate-x-1/2 rounded bg-[var(--panel-3)] px-1 text-[10px]">{fmt(hover)}</span>
                </div>
              )}
              <div className="absolute inset-y-0 w-px bg-white" style={{ left: pct(time) }}>
                <div className="absolute -left-[4px] -top-1 h-2 w-2 rotate-45 bg-white" />
              </div>
            </div>
          </div>
        </div>
      </div>

      <div className="border-t border-[var(--border)] p-4">
        <div className="mb-2 flex flex-wrap items-center gap-1.5">
          <span className="mr-1 text-[12px] subtle">Signals</span>
          {METRICS.map((m) => {
            const on = shown.has(m);
            return (
              <button
                key={m}
                onClick={() => {
                  const n = new Set(shown);
                  on ? n.delete(m) : n.add(m);
                  setShown(n);
                }}
                className="tag transition hover:text-[var(--text-primary)]"
                style={on ? { color: "var(--text-primary)", borderColor: "var(--border-strong)" } : { opacity: 0.5 }}
                aria-pressed={on}
              >
                <span className="h-2 w-2 rounded-sm" style={{ background: METRIC_COLORS[m] }} />
                {METRIC_LABELS[m]}
              </button>
            );
          })}
        </div>
        <MetricChart times={variant.times} series={series} currentTime={time} events={variant.flagged_events} onSeek={onSeek} height={240} />
        <p className="mt-1 text-[12px] subtle">
          0–100 scale, 50 = typical for this engine. Shaded bands are flagged moments.
          {picture && (
            <>
              {" "}Picture / sound row:{" "}
              <span className="inline-block h-2 w-2 rounded-sm align-middle" style={{ background: "var(--picture)" }} /> picture{" "}
              <span className="inline-block h-2 w-2 rounded-sm align-middle" style={{ background: "var(--sound)" }} /> sound.
            </>
          )}
        </p>
      </div>
    </section>
  );
}
