"use client";
import { useEffect, useState } from "react";
import BrainMap from "./BrainMap";

const VIDEO_STEPS = [
  { emoji: "📤", text: "Uploading your video to the analysis server", s: 0 },
  { emoji: "🗜️", text: "Compressing to 480p · 15 fps · 16 kHz audio", s: 3 },
  { emoji: "👂", text: "Listening: transcribing every spoken word", s: 6 },
  { emoji: "👁️", text: "Watching: extracting what each frame shows", s: 9 },
  { emoji: "🧠", text: "Simulating how an average viewer's cortex responds", s: 12 },
  { emoji: "🗺️", text: "Grouping activity into 7 brain systems", s: 16 },
  { emoji: "📈", text: "Scoring 5 signals and flagging weak moments", s: 19 },
];
const SCRIPT_STEPS = [
  { emoji: "🗣️", text: "Recording a scratch voiceover of your script", s: 0 },
  { emoji: "🎴", text: "Drawing a storyboard card for each line", s: 4 },
  { emoji: "🎞️", text: "Stitching a rough animatic", s: 8 },
  { emoji: "🧠", text: "Simulating how an average viewer's cortex responds", s: 12 },
  { emoji: "🗺️", text: "Grouping activity into 7 brain systems", s: 16 },
  { emoji: "📈", text: "Scoring 5 signals and flagging weak moments", s: 19 },
];

const FACTS = [
  "Viewers decide whether to keep watching within the first 3 seconds.",
  "A surprise or pattern break pulls wandering attention back.",
  "Emotional moments are remembered better than neutral ones.",
  "Too many facts at once and the brain stops processing them.",
  "Cuts that land on the beat make picture and sound feel like one thing.",
  "Faces are the fastest way to grab attention on a screen.",
];

/** Immersive progress view. Steps advance on typical timings; `status`
 *  shows what the server actually reported. */
export default function AnalysisLoader({ status, kind = "video" }: { status: string; kind?: "video" | "script" }) {
  const steps = kind === "script" ? SCRIPT_STEPS : VIDEO_STEPS;
  const [elapsed, setElapsed] = useState(0);
  useEffect(() => {
    const t0 = Date.now();
    const id = setInterval(() => setElapsed((Date.now() - t0) / 1000), 250);
    return () => clearInterval(id);
  }, []);
  const queued = /queue/i.test(status);
  const current = queued ? 0 : steps.reduce((acc, st, i) => (elapsed >= st.s ? i : acc), 0);
  const pct = Math.min(95, (elapsed / 24) * 100);
  const fact = FACTS[Math.floor(elapsed / 5) % FACTS.length];

  return (
    <section className="card card-glow fade-up grid gap-6 overflow-hidden p-6 md:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]" aria-live="polite">
      <div className="relative">
        <div className="absolute inset-0 m-auto h-3/4 w-3/4 rounded-full bg-[var(--accent)]/20 blur-3xl pulse-soft" />
        <BrainMap idle className="relative" />
      </div>
      <div className="flex flex-col justify-center gap-4">
        <div>
          <div className="text-[11px] font-semibold uppercase tracking-[0.18em] text-[var(--accent-2)]">Reading the viewer&apos;s brain</div>
          <div className="text-sm muted">{status || "Starting…"} · {Math.floor(elapsed)} s</div>
        </div>
        <ol className="space-y-2">
          {steps.map((st, i) => (
            <li
              key={st.text}
              className={`flex items-center gap-3 text-sm transition ${i < current ? "opacity-60" : i === current ? "" : "opacity-30"}`}
            >
              <span className={`flex h-7 w-7 items-center justify-center rounded-full ${i === current ? "bg-[var(--accent)]/25 pulse-soft" : "bg-white/5"}`}>
                {i < current ? "✓" : st.emoji}
              </span>
              <span className={i === current ? "font-semibold" : ""}>{st.text}</span>
            </li>
          ))}
        </ol>
        <div className="h-1.5 overflow-hidden rounded-full bg-white/10">
          <div className="h-full rounded-full bg-gradient-to-r from-[#8b7bff] to-[#4fc3ff] transition-all duration-300" style={{ width: `${pct}%` }} />
        </div>
        <p key={fact} className="fade-up text-xs muted">💡 {fact}</p>
      </div>
    </section>
  );
}
