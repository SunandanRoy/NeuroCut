"use client";
import { useEffect, useRef, useState } from "react";
import MetricChart, { fmtTime, type Series } from "./MetricChart";
import { METRICS, METRIC_HELP, METRIC_LABELS, type MetricKey, type Variant } from "@/lib/types";

export const METRIC_COLORS: Record<MetricKey, string> = {
  attention: "var(--series-1)",
  comprehension: "var(--series-2)",
  cognitive_load: "var(--series-3)",
  emotional_salience: "var(--series-4)",
  av_sync: "var(--series-5)",
};

export interface SeekRequest {
  t: number;
  nonce: number;
}

/** Synced HTML5 video + 5-curve timeline. Without a video (Demo Mode) a
 *  simulated playhead runs so the experience is identical. */
export default function TimelinePlayer({
  variant,
  videoUrl,
  seek,
}: {
  variant: Variant;
  videoUrl?: string | null;
  seek?: SeekRequest | null;
}) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const [time, setTime] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [hidden, setHidden] = useState<Set<MetricKey>>(new Set());
  const [showTable, setShowTable] = useState(false);
  const duration = variant.duration_s;

  const seekTo = (t: number) => {
    const clamped = Math.max(0, Math.min(t, duration));
    setTime(clamped);
    if (videoRef.current) videoRef.current.currentTime = clamped;
  };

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

  const series: Series[] = METRICS.filter((m) => !hidden.has(m)).map((m) => ({
    key: m,
    label: METRIC_LABELS[m],
    color: METRIC_COLORS[m],
    values: variant.metrics[m],
    dashed: m === "cognitive_load",
  }));

  const idx = Math.min(variant.times.length - 1, Math.round(time / 2));

  return (
    <div className="space-y-4">
      <div className="grid gap-4 lg:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]">
        <div className="card overflow-hidden">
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
            <div className="flex aspect-video w-full flex-col items-center justify-center gap-2 bg-black/60 text-center">
              <span className="text-sm muted">Demo Mode: no video loaded</span>
              <span className="text-3xl font-semibold tabular-nums">{fmtTime(time)}</span>
              <span className="max-w-xs px-4 text-xs muted">
                {variant.transcript.find((w) => w.start <= time && time <= w.end + 0.6)?.text ?? "…"}
              </span>
            </div>
          )}
          <div className="flex items-center gap-3 border-t border-[var(--border)] p-3">
            {!videoUrl && (
              <button onClick={togglePlay} className="rounded-md bg-[var(--surface-2)] px-3 py-1 text-sm hover:bg-[#2e2e2e]">
                {playing ? "Pause" : "Play"}
              </button>
            )}
            <span className="text-sm tabular-nums muted">
              {fmtTime(time)} / {fmtTime(duration)}
            </span>
          </div>
        </div>

        <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
          {METRICS.map((m) => (
            <button
              key={m}
              title={METRIC_HELP[m]}
              onClick={() => {
                const next = new Set(hidden);
                next.has(m) ? next.delete(m) : next.add(m);
                setHidden(next);
              }}
              className={`card p-3 text-left transition ${hidden.has(m) ? "opacity-40" : ""}`}
            >
              <div className="flex items-center gap-2 text-xs muted">
                <span className="inline-block h-0.5 w-4" style={{ background: METRIC_COLORS[m] }} />
                {METRIC_LABELS[m]}
              </div>
              <div className="mt-1 text-2xl font-semibold tabular-nums">{Math.round(variant.metrics[m][idx] ?? 0)}</div>
              <div className="text-xs muted">avg {variant.summary[m]}</div>
            </button>
          ))}
          <div className="card p-3">
            <div className="text-xs muted">Hook (first 6 s)</div>
            <div className="mt-1 text-2xl font-semibold tabular-nums">{variant.summary.hook_score}</div>
            <div className="text-xs muted">NeuroScore {variant.summary.neuro_score}</div>
          </div>
        </div>
      </div>

      <div className="card p-4">
        <div className="mb-2 flex items-center justify-between">
          <h3 className="text-sm font-medium">Predicted cognitive response over time (0–100)</h3>
          <button onClick={() => setShowTable((s) => !s)} className="text-xs muted underline">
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
                  <tr key={t} className="cursor-pointer hover:bg-[var(--surface-2)]" onClick={() => seekTo(t)}>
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
        <p className="mt-2 text-xs muted">Shaded bands = flagged moments (red high, amber medium, grey low). Click the chart to jump the video.</p>
      </div>
    </div>
  );
}
