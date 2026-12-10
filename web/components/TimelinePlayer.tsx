"use client";
import { useEffect, useRef, useState } from "react";
import MetricChart, { fmtTime, type Series } from "./MetricChart";
import BrainMap from "./BrainMap";
import { Meter } from "./ui";
import { METRICS, METRIC_HELP, METRIC_LABELS, type MetricKey, type Variant } from "@/lib/types";
import { METRIC_COLORS, METRIC_STORY, narrate, systemLevels, type SystemId } from "@/lib/brain";

export { METRIC_COLORS };

export interface SeekRequest {
  t: number;
  nonce: number;
}

const SEV_COLOR = { high: "#eb6263", medium: "#d28e05", low: "#9c9c9c" } as const;

/** Synced video + live brain map + 5-curve timeline. Without a video (Demo
 *  Mode) a simulated playhead runs so the experience is identical. */
export default function TimelinePlayer({
  variant,
  videoUrl,
  seek,
  selected,
  onSelectSystem,
  onTime,
}: {
  variant: Variant;
  videoUrl?: string | null;
  seek?: SeekRequest | null;
  selected?: SystemId | null;
  onSelectSystem?: (id: SystemId) => void;
  onTime?: (t: number) => void;
}) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const [time, setTime] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [hidden, setHidden] = useState<Set<MetricKey>>(new Set());
  const [showTable, setShowTable] = useState(false);
  const duration = variant.duration_s;
  const events = [...variant.flagged_events].sort((a, b) => a.start_s - b.start_s);

  const seekTo = (t: number) => {
    const clamped = Math.max(0, Math.min(t, duration));
    setTime(clamped);
    if (videoRef.current) videoRef.current.currentTime = clamped;
  };

  useEffect(() => onTime?.(time), [time, onTime]);

  useEffect(() => {
    if (seek) seekTo(seek.t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [seek?.nonce]);

  // Simulated playhead when there is no real video.
  useEffect(() => {
    if (videoUrl || !playing) return;
    const id = setInterval(() => {
      setTime((t) => {
        if (t + 0.1 >= duration) {
          setPlaying(false);
          return duration;
        }
        return t + 0.1;
      });
    }, 100);
    return () => clearInterval(id);
  }, [playing, videoUrl, duration]);

  const togglePlay = () => {
    const v = videoRef.current;
    if (v) (v.paused ? v.play() : v.pause());
    else {
      if (time >= duration) setTime(0);
      setPlaying((p) => !p);
    }
  };

  // Keyboard: space = play/pause, ←/→ = previous/next flagged moment.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement)?.tagName;
      if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT" || tag === "VIDEO") return;
      if (e.code === "Space") {
        e.preventDefault();
        togglePlay();
      } else if (e.key === "ArrowRight") {
        const next = events.find((ev) => ev.start_s > time + 0.5);
        if (next) seekTo(next.start_s);
      } else if (e.key === "ArrowLeft") {
        const prev = [...events].reverse().find((ev) => ev.start_s < time - 0.5);
        seekTo(prev ? prev.start_s : 0);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  const series: Series[] = METRICS.filter((m) => !hidden.has(m)).map((m) => ({
    key: m,
    label: METRIC_LABELS[m],
    color: METRIC_COLORS[m],
    values: variant.metrics[m],
    dashed: m === "cognitive_load",
  }));

  // Interpolate between 2 s grid points for smooth live values.
  const live = Object.fromEntries(
    METRICS.map((m) => {
      const xs = variant.metrics[m];
      const f = Math.max(0, Math.min(xs.length - 1, time / 2));
      const i = Math.floor(f);
      const j = Math.min(xs.length - 1, i + 1);
      return [m, xs[i] + (xs[j] - xs[i]) * (f - i)];
    }),
  ) as Record<MetricKey, number>;
  const story = narrate(live);
  const activeEvent = events.find((e) => time >= e.start_s && time <= e.end_s + 0.5);
  const caption = variant.transcript.find((w) => w.start <= time && time <= w.end + 0.6)?.text;

  return (
    <div className="space-y-4">
      <div className="grid gap-4 lg:grid-cols-[minmax(0,5fr)_minmax(0,4fr)]">
        <div className="card overflow-hidden">
          <div className="relative">
            {videoUrl ? (
              <video
                ref={videoRef}
                src={videoUrl}
                controls
                className="aspect-video w-full bg-black"
                onTimeUpdate={(e) => setTime(e.currentTarget.currentTime)}
                onPlay={() => setPlaying(true)}
                onPause={() => setPlaying(false)}
              />
            ) : (
              <div className="relative flex aspect-video w-full flex-col items-center justify-center gap-3 overflow-hidden bg-gradient-to-br from-[#1a1440] to-[#0b0918] text-center">
                <div className="absolute inset-0 opacity-30 shimmer" />
                <span className="chip">🎞️ Demo playback · no video file</span>
                <span className="text-5xl font-bold tabular-nums">{fmtTime(time)}</span>
                <span className="max-w-sm px-4 text-sm text-white/80">{caption ? `“…${caption}…”` : "…"}</span>
                <button onClick={togglePlay} className="btn-primary px-5 py-2 text-sm">
                  {playing ? "❚❚ Pause" : "▶ Play simulation"}
                </button>
              </div>
            )}
            {activeEvent && (
              <div
                className="absolute right-3 top-3 rounded-full bg-black/70 px-3 py-1 text-xs backdrop-blur"
                style={{ color: SEV_COLOR[activeEvent.severity] }}
              >
                {activeEvent.severity === "high" ? "▲" : activeEvent.severity === "medium" ? "◆" : "●"} Flagged moment ·{" "}
                {activeEvent.severity}
              </div>
            )}
          </div>

          {/* Attention heat strip with flag markers: click to seek. */}
          <div className="px-3 pt-3">
            <div className="mb-1 flex items-center justify-between text-[11px] muted">
              <span>Attention along the video</span>
              <span className="hidden sm:inline">Space: play/pause · ←/→: jump between flagged moments</span>
            </div>
            <div
              className="relative h-7 cursor-pointer overflow-hidden rounded-lg"
              onClick={(e) => {
                const r = e.currentTarget.getBoundingClientRect();
                seekTo(((e.clientX - r.left) / r.width) * duration);
              }}
            >
              <div className="flex h-full">
                {variant.metrics.attention.map((a, i) => (
                  <div
                    key={i}
                    className="h-full flex-1"
                    style={{ background: `color-mix(in oklab, var(--series-1) ${Math.round(a)}%, #120f24)` }}
                  />
                ))}
              </div>
              {events.map((e) => (
                <div
                  key={e.id}
                  className="absolute inset-y-0 border-x"
                  style={{
                    left: `${(e.start_s / duration) * 100}%`,
                    width: `${Math.max(1, ((e.end_s - e.start_s) / duration) * 100)}%`,
                    borderColor: SEV_COLOR[e.severity],
                    background: `${SEV_COLOR[e.severity]}22`,
                  }}
                />
              ))}
              <div className="absolute inset-y-0 w-0.5 bg-white shadow-[0_0_8px_white]" style={{ left: `${(time / duration) * 100}%` }} />
            </div>
          </div>
          <div className="flex items-center gap-3 p-3 text-sm">
            <span className="tabular-nums muted">
              {fmtTime(time)} / {fmtTime(duration)}
            </span>
            <span className="ml-auto truncate text-xs">
              {story.icon} <span className="muted">Right now:</span> {story.text}
            </span>
          </div>
        </div>

        <div className="card flex flex-col p-4">
          <div className="mb-1 flex items-center justify-between">
            <div>
              <div className="text-[11px] font-semibold uppercase tracking-[0.18em] text-[var(--accent-2)]">Live brain map</div>
              <div className="text-sm muted">Predicted activity of 7 brain systems at {fmtTime(time)}</div>
            </div>
            <span className={`h-2.5 w-2.5 rounded-full ${playing ? "bg-[#3fd99a] pulse-soft" : "bg-white/30"}`} />
          </div>
          <BrainMap levels={systemLevels(live)} selected={selected} onSelect={onSelectSystem} />
          <div className="mt-auto space-y-2">
            {METRICS.map((m) => (
              <button
                key={m}
                title={METRIC_HELP[m]}
                onClick={() => {
                  const next = new Set(hidden);
                  next.has(m) ? next.delete(m) : next.add(m);
                  setHidden(next);
                }}
                className={`grid w-full grid-cols-[1.4rem_7.5rem_minmax(0,1fr)_2rem] items-center gap-2 text-left text-xs transition ${
                  hidden.has(m) ? "opacity-35" : ""
                }`}
              >
                <span>{METRIC_STORY[m].icon}</span>
                <span className="truncate">{METRIC_LABELS[m]}</span>
                <Meter value={live[m]} color={METRIC_COLORS[m]} />
                <span className="text-right font-semibold tabular-nums">{Math.round(live[m])}</span>
              </button>
            ))}
            <p className="text-[10px] muted">Tap a signal to hide/show it on the chart. Tap a glowing region to learn about it.</p>
          </div>
        </div>
      </div>

      <div className="card p-4">
        <div className="mb-2 flex items-center justify-between">
          <div>
            <div className="text-[11px] font-semibold uppercase tracking-[0.18em] text-[var(--accent-2)]">Timeline</div>
            <h3 className="text-sm font-medium">Predicted viewer response, second by second (0–100, 50 = typical)</h3>
          </div>
          <button onClick={() => setShowTable((s) => !s)} className="btn-ghost px-2 py-1 text-xs">
            {showTable ? "Show chart" : "Show table"}
          </button>
        </div>
        {showTable ? (
          <div className="max-h-72 overflow-auto text-xs">
            <table className="w-full tabular-nums">
              <thead className="muted">
                <tr>
                  <th className="text-left">Time</th>
                  {METRICS.map((m) => (
                    <th key={m} className="text-right">{METRIC_LABELS[m]}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {variant.times.map((t, i) => (
                  <tr key={t} className="cursor-pointer hover:bg-white/5" onClick={() => seekTo(t)}>
                    <td>{fmtTime(t)}</td>
                    {METRICS.map((m) => (
                      <td key={m} className="text-right">{Math.round(variant.metrics[m][i])}</td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <MetricChart times={variant.times} series={series} currentTime={time} events={variant.flagged_events} onSeek={seekTo} />
        )}
        <p className="mt-2 text-xs muted">
          Shaded bands are flagged moments: ▲ red = high, ◆ amber = medium, ● grey = low. Click anywhere on the chart to jump there.
        </p>
      </div>
    </div>
  );
}
