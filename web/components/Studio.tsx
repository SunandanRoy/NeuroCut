"use client";
import { useEffect, useMemo, useRef, useState } from "react";
import dynamic from "next/dynamic";
import { Captions, Pause, Play, RotateCw, Scissors, ScanEye, Flag, Activity, Keyboard, Crosshair, EarOff } from "lucide-react";
import FocusOverlay from "./FocusOverlay";
import { HeatLegend } from "./Brain3D";
import { LevelBar, Seg, SEVERITY } from "./kit";
import type { BrainView } from "./Brain3D";
import { driverAt, fmt, focusAt, keyMoments, objectsAt } from "@/lib/insights";
import { BRAIN_SYSTEMS, METRIC_COLORS, METRIC_LABELS_SHORT, SYSTEM_BY_ID, narrate, systemLevels, type SystemId } from "@/lib/brain";
import { EVENT_INFO } from "@/lib/events";
import { METRICS, METRIC_LABELS, type MetricKey, type Variant } from "@/lib/types";

const Brain3D = dynamic(() => import("./Brain3D"), { ssr: false, loading: () => <div style={{ height: 300 }} /> });

export interface SeekRequest {
  t: number;
  nonce: number;
}

/** Metric values at time t, linearly interpolated on the 2 s grid. */
export function valuesAt(v: Variant, t: number): Record<MetricKey, number> {
  return Object.fromEntries(
    METRICS.map((m) => {
      const xs = v.metrics[m];
      const f = Math.max(0, Math.min(xs.length - 1, t / 2));
      const i = Math.floor(f);
      const j = Math.min(xs.length - 1, i + 1);
      return [m, xs[i] + (xs[j] - xs[i]) * (f - i)];
    }),
  ) as Record<MetricKey, number>;
}

interface Note {
  t: number;
  text: string;
  Icon: typeof Scissors;
  color?: string;
}

/** Video with live annotations, beside the live 3D brain. */
export default function Studio({
  variant,
  videoUrl,
  seek,
  onTime,
  selected,
  highlight = null,
  onSelect,
}: {
  variant: Variant;
  videoUrl?: string | null;
  seek?: SeekRequest | null;
  onTime: (t: number) => void;
  selected: SystemId;
  highlight?: SystemId | null;
  onSelect: (id: SystemId) => void;
}) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const [time, setTime] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [hud, setHud] = useState(true);
  const [view, setView] = useState<BrainView>("left");
  const [surface, setSurface] = useState<"folded" | "inflated">("folded");
  const [rotate, setRotate] = useState(false);
  const [keys, setKeys] = useState(false);
  const [showFocus, setShowFocus] = useState(true);
  const [aspect, setAspect] = useState(16 / 9);
  const hasFocus = useMemo(() => (variant.objects ?? []).some((o) => o.focus), [variant]);
  const duration = variant.duration_s;
  const events = useMemo(() => [...variant.flagged_events].sort((a, b) => a.start_s - b.start_s), [variant]);
  const cuts = variant.scene?.cuts ?? [];

  const seekTo = (t: number) => {
    const c = Math.max(0, Math.min(t, duration));
    setTime(c);
    if (videoRef.current) videoRef.current.currentTime = c;
  };
  // Report time to the parent (timeline, chart) at most ~8 times a second.
  const reported = useRef({ t: -1, at: 0 });
  useEffect(() => {
    const now = performance.now();
    const r = reported.current;
    if (Math.abs(time - r.t) < 1e-3) return;
    if (playing && now - r.at < 120) return;
    reported.current = { t: time, at: now };
    onTime(time);
  }, [time, playing, onTime]);
  useEffect(() => {
    if (seek) seekTo(seek.t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [seek?.nonce]);

  // Simulated playhead when there is no video file (Demo Mode).
  useEffect(() => {
    if (videoUrl || !playing) return;
    let last = performance.now();
    const id = setInterval(() => {
      const now = performance.now();
      const dt = (now - last) / 1000;
      last = now;
      setTime((t) => Math.min(duration, t + dt));
    }, 50);
    return () => clearInterval(id);
  }, [playing, videoUrl, duration]);

  useEffect(() => {
    if (!videoUrl && playing && time >= duration) setPlaying(false);
  }, [time, playing, duration, videoUrl]);

  const toggle = () => {
    const v = videoRef.current;
    if (v) (v.paused ? v.play() : v.pause());
    else {
      if (time >= duration) setTime(0);
      setPlaying((p) => !p);
    }
  };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement)?.tagName;
      if (["INPUT", "TEXTAREA", "SELECT", "BUTTON"].includes(tag) && e.code === "Space") return;
      if (["INPUT", "TEXTAREA", "SELECT"].includes(tag)) return;
      if (e.code === "Space") {
        e.preventDefault();
        toggle();
      } else if (e.key === "ArrowRight") {
        const n = events.find((ev) => ev.start_s > time + 0.5);
        if (n) seekTo(n.start_s);
      } else if (e.key === "ArrowLeft") {
        const p = [...events].reverse().find((ev) => ev.start_s < time - 0.5);
        seekTo(p ? p.start_s : 0);
      } else if (e.key === "." || e.key === ",") {
        seekTo(time + (e.key === "." ? 2 : -2));
      } else if (e.key.toLowerCase() === "a") setHud((h) => !h);
      else if (e.key.toLowerCase() === "f") setShowFocus((f) => !f);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  const live = valuesAt(variant, time);
  const levels = systemLevels(live);
  const story = narrate(live);
  const shot = cuts.filter((c) => c <= time + 0.01).length + 1;
  const objects = objectsAt(variant, time).filter((o) => o.p >= 0.12).slice(0, 2);
  const active = events.find((e) => time >= e.start_s && time <= e.end_s + 0.5);
  const caption = useMemo(
    () => variant.transcript.filter((w) => w.start <= time + 1.2 && w.end >= time - 1.2),
    [variant, time],
  );
  const unclear = variant.speech?.unclear ?? [];
  const isUnclear = (w: { start: number; end: number }) => unclear.some((u) => w.start < u.end + 0.01 && w.end > u.start - 0.01);
  const focus = hasFocus && showFocus ? focusAt(variant, time) : null;
  const picture = driverAt(variant, time);

  const notes: Note[] = useMemo(() => {
    const [peak, dip] = keyMoments(variant);
    return [
      ...cuts.map((c, i) => ({ t: c, text: `Cut · shot ${i + 2}`, Icon: Scissors })),
      ...events.map((e) => ({ t: e.start_s, text: EVENT_INFO[e.type].starts, Icon: Flag, color: SEVERITY[e.severity].color })),
      { t: peak.t, text: `Peak attention · ${Math.round(peak.value)}`, Icon: Activity, color: "var(--status-good)" },
      { t: dip.t, text: `Lowest attention · ${Math.round(dip.value)}`, Icon: Activity, color: "var(--status-medium)" },
      ...(variant.speech?.unclear ?? []).map((u) => ({ t: u.start, text: `Hard to catch · “${u.text}”`, Icon: EarOff, color: "var(--status-medium)" })),
    ];
  }, [variant, cuts, events]);
  const toasts = notes.filter((n) => time >= n.t && time < n.t + 2.2).slice(-3);
  const sys = SYSTEM_BY_ID[selected];

  return (
    <section className="grid gap-4 xl:grid-cols-[minmax(0,7fr)_minmax(0,5fr)]">
      <div className="panel overflow-hidden">
        <div className="relative bg-black">
          {videoUrl ? (
            <video
              ref={videoRef}
              src={videoUrl}
              className="aspect-video w-full"
              onTimeUpdate={(e) => setTime(e.currentTarget.currentTime)}
              onPlay={() => setPlaying(true)}
              onPause={() => setPlaying(false)}
              onLoadedMetadata={(e) => {
                const el = e.currentTarget;
                if (el.videoWidth && el.videoHeight) setAspect(el.videoWidth / el.videoHeight);
              }}
              onClick={toggle}
              playsInline
            />
          ) : (
            <div className="flex aspect-video w-full flex-col items-center justify-center gap-2 bg-[radial-gradient(ellipse_at_center,#17171c,#09090b)]">
              <span className="eyebrow">Demo playback · no video file</span>
              <span className="num text-5xl font-semibold">{fmt(time)}</span>
            </div>
          )}

          {hud && focus && <FocusOverlay focus={focus.focus} view={variant.vision_view} aspect={videoUrl ? aspect : 16 / 9} />}
          {hud && (
            <div className="pointer-events-none absolute inset-0 p-3 text-[12px]">
              <div className="flex items-start justify-between gap-2">
                <div className="flex flex-col items-start gap-1.5">
                  <span className="hud-pop inline-flex items-center gap-1.5 rounded-md bg-black/65 px-2 py-1 backdrop-blur">
                    <Scissors size={12} className="subtle" />
                    <span className="num">Shot {shot}</span>
                    <span className="subtle num">· {fmt(time)}</span>
                  </span>
                  {objects.map((o) => (
                    <span
                      key={o.name}
                      className="hud-pop inline-flex items-center gap-1.5 rounded-md bg-black/65 px-2 py-1 backdrop-blur"
                      title={focus?.name === o.name ? "The glow marks where the image model found this. It is not eye-tracking." : undefined}
                    >
                      {focus?.name === o.name ? <Crosshair size={12} style={{ color: "#ffd27a" }} /> : <ScanEye size={12} className="subtle" />}
                      <span className="capitalize">{o.name}</span>
                      <span className="num subtle">{Math.round(o.p * 100)}%</span>
                    </span>
                  ))}
                </div>
                {active && (
                  <span
                    className="hud-pop inline-flex items-center gap-1.5 rounded-md bg-black/70 px-2 py-1 backdrop-blur"
                    style={{ color: SEVERITY[active.severity].color }}
                  >
                    {(() => {
                      const I = SEVERITY[active.severity].Icon;
                      return <I size={12} />;
                    })()}
                    {EVENT_INFO[active.type].name} · {SEVERITY[active.severity].label}
                  </span>
                )}
              </div>
              <div className="absolute bottom-3 right-3 flex flex-col items-end gap-1.5">
                {toasts.map((n) => (
                  <span key={`${n.t}-${n.text}`} className="hud-pop inline-flex items-center gap-1.5 rounded-md bg-black/70 px-2 py-1 backdrop-blur">
                    <n.Icon size={12} style={{ color: n.color }} />
                    {n.text}
                  </span>
                ))}
              </div>
              {caption.length > 0 && (
                <div className="absolute inset-x-0 bottom-12 flex justify-center px-10">
                  <span className="max-w-[80%] rounded bg-black/70 px-2 py-0.5 text-center text-[13px] leading-snug">
                    {caption.map((w, i) => (
                      <span key={`${w.start}-${i}`}>
                        {i > 0 && " "}
                        {isUnclear(w) ? (
                          <span className="underline decoration-dotted decoration-2 underline-offset-4" style={{ textDecorationColor: "var(--status-medium)" }}>
                            {w.text}
                          </span>
                        ) : (
                          w.text
                        )}
                      </span>
                    ))}
                  </span>
                </div>
              )}
            </div>
          )}
        </div>

        {/* Transport */}
        <div className="flex flex-wrap items-center gap-2 border-t border-[var(--border)] px-3 py-2">
          <button className="btn btn-sm" onClick={toggle} aria-label={playing ? "Pause" : "Play"}>
            {playing ? <Pause size={14} /> : <Play size={14} />}
          </button>
          <span className="num text-[13px] muted">
            {fmt(time)} / {fmt(duration)}
          </span>
          <input
            type="range"
            min={0}
            max={duration}
            step={0.1}
            value={time}
            onChange={(e) => seekTo(Number(e.target.value))}
            className="mx-2 min-w-24 flex-1"
            aria-label="Seek"
          />
          <button className={`btn btn-sm ${hud ? "" : "btn-quiet"}`} onClick={() => setHud((h) => !h)} title="Toggle annotations (A)">
            <Captions size={14} /> Annotations
          </button>
          {hasFocus && (
            <button
              className={`btn btn-sm ${showFocus ? "" : "btn-quiet"}`}
              onClick={() => setShowFocus((f) => !f)}
              title="Glow where the image model found the labelled object (F). Not eye-tracking."
            >
              <Crosshair size={14} /> Focus
            </button>
          )}
          <div className="relative">
            <button className="btn btn-quiet btn-sm" onClick={() => setKeys((k) => !k)} aria-label="Keyboard shortcuts">
              <Keyboard size={14} />
            </button>
            {keys && (
              <div className="absolute bottom-9 right-0 z-20 w-56 rounded-lg border border-[var(--border-strong)] bg-[var(--panel-2)] p-3 text-[12px] shadow-2xl">
                {[
                  ["Space", "Play / pause"],
                  ["← →", "Previous / next flagged moment"],
                  [", .", "Back / forward 2 s"],
                  ["A", "Toggle annotations"],
                  ["F", "Toggle focus glow"],
                ].map(([k, d]) => (
                  <div key={k} className="flex justify-between py-0.5">
                    <kbd className="rounded border border-[var(--border-strong)] px-1 font-mono">{k}</kbd>
                    <span className="muted">{d}</span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
        <div className="flex items-center gap-2 border-t border-[var(--border)] px-4 py-2.5 text-[13px]">
          <span className="subtle">Right now</span>
          <span className="truncate">{story.text}</span>
        </div>
        <div className="border-t border-[var(--border)] px-4 py-3">
          <div className="eyebrow mb-2">Live signals</div>
          <div className="grid gap-x-8 gap-y-2.5 sm:grid-cols-2">
            {METRICS.map((m) => (
              <div key={m} className="grid grid-cols-[minmax(0,8rem)_minmax(0,1fr)_2rem] items-center gap-3 text-[13px]">
                <span className="flex items-center gap-1.5 truncate muted">
                  <span className="h-2 w-2 shrink-0 rounded-sm" style={{ background: METRIC_COLORS[m] }} />
                  {METRIC_LABELS[m]}
                </span>
                <div className="relative h-1.5 rounded-full bg-[var(--panel-3)]">
                  <div className="absolute inset-y-0 left-1/2 w-px bg-[var(--border-strong)]" />
                  <div className="h-full rounded-full transition-all duration-300" style={{ width: `${Math.max(0, Math.min(100, live[m]))}%`, background: METRIC_COLORS[m] }} />
                </div>
                <span className="num text-right">{Math.round(live[m])}</span>
              </div>
            ))}
          </div>
          <div
            className={`mt-4 grid gap-px overflow-hidden rounded-lg border border-[var(--border)] bg-[var(--border)] text-[12px] ${
              picture == null ? "grid-cols-3" : "grid-cols-2 sm:grid-cols-4"
            }`}
          >
            {[
              ["Shot", `${shot}`],
              ["On screen", objects[0]?.name ?? "–"],
              ["Pace", variant.scene ? `${(variant.scene.speech_rate[Math.min(variant.scene.speech_rate.length - 1, Math.round(time / 2))] ?? 0).toFixed(1)} w/s` : "–"],
              ...(picture == null ? [] : [["Driven by", picture >= 50 ? `Picture ${Math.round(picture)}%` : `Sound ${Math.round(100 - picture)}%`]]),
            ].map(([k, v]) => (
              <div
                key={k}
                className="bg-[var(--panel)] px-3 py-2"
                title={k === "Driven by" ? "How much the predicted response leans on the picture vs the sound right now, measured by removing each one." : undefined}
              >
                <div className="subtle">{k}</div>
                <div className={`num truncate ${k === "On screen" ? "capitalize" : ""}`}>{v}</div>
              </div>
            ))}
          </div>
        </div>
      </div>

      <div className="panel flex flex-col overflow-hidden">
        <div className="flex flex-wrap items-center gap-2 border-b border-[var(--border)] px-4 py-3">
          <div className="mr-auto">
            <div className="eyebrow">Brain response</div>
            <div className="num text-[13px] muted">Predicted cortical activity at {fmt(time)}</div>
          </div>
          <button className={`btn btn-sm ${rotate ? "" : "btn-quiet"}`} onClick={() => setRotate((r) => !r)} title="Auto-rotate">
            <RotateCw size={13} />
          </button>
        </div>
        <div className="relative">
          <Brain3D
            levels={levels}
            selected={highlight}
            onSelect={onSelect}
            view={view}
            inflate={surface === "inflated" ? 1 : 0}
            autoRotate={rotate}
            height={300}
          />
          <div className="absolute bottom-2 left-3">
            <HeatLegend />
          </div>
        </div>
        <div className="flex flex-wrap items-center justify-between gap-2 border-y border-[var(--border)] px-3 py-2">
          <Seg
            label="View"
            value={view}
            onChange={setView}
            options={[
              { id: "left", label: "Left" },
              { id: "right", label: "Right" },
              { id: "top", label: "Top" },
              { id: "front", label: "Front" },
              { id: "back", label: "Back" },
            ]}
          />
          <Seg
            label="Surface"
            value={surface}
            onChange={setSurface}
            options={[
              { id: "folded", label: "Folded", title: "The real folded cortex" },
              { id: "inflated", label: "Inflated", title: "Unfolded so hidden areas inside folds are visible" },
            ]}
          />
        </div>
        <ul className="divide-y divide-[var(--border)]">
          {BRAIN_SYSTEMS.map((s) => (
            <li key={s.id}>
              <button
                onClick={() => onSelect(s.id)}
                className={`grid w-full grid-cols-[minmax(0,9rem)_minmax(0,1fr)_2.2rem] items-center gap-3 px-4 py-2 text-left text-[13px] transition ${
                  selected === s.id ? "bg-[var(--panel-2)]" : "hover:bg-[var(--panel-2)]/60"
                }`}
                aria-pressed={selected === s.id}
              >
                <span className={`truncate ${selected === s.id ? "font-medium" : "muted"}`}>{s.name}</span>
                <LevelBar value={levels[s.id]} />
                <span className="num text-right">{Math.round(levels[s.id])}</span>
              </button>
            </li>
          ))}
        </ul>
        <div key={sys.id} className="fade-in border-t border-[var(--border)] px-4 py-3 text-[13px]">
          <div className="font-medium">
            {sys.name} <span className="subtle">· {sys.where}</span>
          </div>
          <p className="mt-1 muted">{sys.does}</p>
          <div className="mt-2 grid grid-cols-2 gap-3">
            <div>
              <div className="eyebrow mb-1">Raises it</div>
              <ul className="space-y-0.5 muted">
                {sys.triggers.slice(0, 3).map((t) => (
                  <li key={t}>{t}</li>
                ))}
              </ul>
            </div>
            <div>
              <div className="eyebrow mb-1">Lowers it</div>
              <ul className="space-y-0.5 muted">
                {sys.drains.slice(0, 3).map((t) => (
                  <li key={t}>{t}</li>
                ))}
              </ul>
            </div>
          </div>
          <p className="mt-2 text-[11px] subtle">
            Feeds {sys.metrics.map((m) => METRIC_LABELS_SHORT[m]).join(" and ")}. {sys.science}. Each system is coloured by its
            predicted level; variation within a system is illustrative.
          </p>
        </div>
      </div>
    </section>
  );
}
