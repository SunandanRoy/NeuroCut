"use client";
import { useEffect, useState } from "react";
import dynamic from "next/dynamic";
import { Check, LoaderCircle } from "lucide-react";

const Brain3D = dynamic(() => import("./Brain3D"), { ssr: false, loading: () => <div style={{ height: 260 }} /> });

const VIDEO_STEPS = [
  { text: "Uploading to the analysis server", s: 0 },
  { text: "Normalising to 480p, 15 fps, 16 kHz audio", s: 3 },
  { text: "Transcribing speech", s: 6 },
  { text: "Detecting shots and sampling frames", s: 9 },
  { text: "Predicting cortical response", s: 12 },
  { text: "Mapping activity to 7 brain systems", s: 16 },
  { text: "Scoring signals and flagging moments", s: 19 },
];
const SCRIPT_STEPS = [
  { text: "Synthesising a scratch voiceover", s: 0 },
  { text: "Rendering a storyboard animatic", s: 4 },
  { text: "Predicting cortical response", s: 10 },
  { text: "Mapping activity to 7 brain systems", s: 15 },
  { text: "Scoring signals and flagging moments", s: 19 },
];

/** Progress view. Step timing is a typical estimate; `status` is what the server reported. */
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

  return (
    <section className="panel fade-in grid overflow-hidden md:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]" aria-live="polite">
      <div className="border-b border-[var(--border)] md:border-b-0 md:border-r">
        <Brain3D idle autoRotate height={280} />
      </div>
      <div className="flex flex-col justify-center gap-4 p-6">
        <div>
          <div className="eyebrow">Analysing</div>
          <div className="num text-[13px] muted">
            {status || "Starting"} · {Math.floor(elapsed)} s
          </div>
        </div>
        <ol className="space-y-2.5">
          {steps.map((st, i) => (
            <li key={st.text} className={`flex items-center gap-2.5 text-[13px] ${i > current ? "subtle" : ""}`}>
              <span className="flex h-4 w-4 items-center justify-center">
                {i < current ? (
                  <Check size={14} className="text-[var(--status-good)]" />
                ) : i === current ? (
                  <LoaderCircle size={14} className="animate-spin" />
                ) : (
                  <span className="h-1.5 w-1.5 rounded-full bg-[var(--border-strong)]" />
                )}
              </span>
              {st.text}
            </li>
          ))}
        </ol>
        <div className="indeterminate h-1 rounded-full bg-[var(--panel-3)]" />
        <p className="text-[12px] subtle">Typically 10–40 s. Longer videos and busy queues take more.</p>
      </div>
    </section>
  );
}
