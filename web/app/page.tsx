"use client";
import { useEffect, useRef, useState } from "react";
import ScriptPrevisTab from "@/components/ScriptPrevisTab";
import TournamentView from "@/components/TournamentView";
import ResultsDeck from "@/components/ResultsDeck";
import AnalysisLoader from "@/components/AnalysisLoader";
import BrainMap from "@/components/BrainMap";
import { HF_SPACE, analyzeSingle, analyzeTournament, checkVideo } from "@/lib/hfClient";
import { SAMPLE_SINGLE, SAMPLE_TOURNAMENT } from "@/lib/sampleData";
import { BRAIN_SYSTEMS } from "@/lib/brain";
import type { AnalysisResult } from "@/lib/types";

type Tab = "script" | "tournament" | "single";
const TABS: { id: Tab; step: string; emoji: string; label: string; blurb: string }[] = [
  { id: "script", step: "1", emoji: "📝", label: "Script Simulator", blurb: "Hear how a script lands before you shoot a frame." },
  { id: "tournament", step: "2", emoji: "🏆", label: "Edit Tournament", blurb: "Pit 2–3 cuts against each other. The brain picks a winner." },
  { id: "single", step: "3", emoji: "🩺", label: "Cut Fixer", blurb: "Find the weak seconds in one cut and get exact fixes." },
];

const HOW = [
  { emoji: "🎬", title: "You upload", text: "A script, or one to three cuts of up to 90 s." },
  { emoji: "🧠", title: "A model watches", text: "A brain-encoding AI predicts how an average viewer's cortex responds, second by second." },
  { emoji: "🗺️", title: "We read 7 brain systems", text: "Focus, surprise, story, working memory, feeling, sight and sound." },
  { emoji: "✂️", title: "You get fixes", text: "Five plain-English signals, flagged moments and exact cut and rewrite suggestions." },
];

function EngineBanner({ result, demo }: { result: AnalysisResult | null; demo: boolean }) {
  const msgs: { icon: string; text: string }[] = [];
  if (demo) msgs.push({ icon: "🎮", text: "Demo Mode: pre-computed results. Nothing is uploaded." });
  if (result?.engine.degraded) msgs.push({ icon: "⚠️", text: result.engine.note });
  if (result && !result.engine.is_neural)
    msgs.push({ icon: "ℹ️", text: `Engine: ${result.engine.name}. A fast feature-based estimate, not a neural brain model. Treat scores as directional.` });
  if (result && result.engine.is_neural)
    msgs.push({ icon: "🧠", text: `Engine: ${result.engine.name}, a distilled brain-encoding model predicting average viewer responses.` });
  if (!msgs.length) return null;
  return (
    <div className="flex flex-wrap gap-2">
      {msgs.map((m) => (
        <span key={m.text} className="chip border-[#d28e05]/40 bg-[#d28e05]/10 py-1 text-[#f2c66d]">
          {m.icon} {m.text}
        </span>
      ))}
    </div>
  );
}

function FilePick({ label, hint, file, onChange }: { label: string; hint: string; file: File | null; onChange: (f: File | null) => void }) {
  const [over, setOver] = useState(false);
  const [preview, setPreview] = useState<string | null>(null);
  useEffect(() => {
    if (!file) return setPreview(null);
    const u = URL.createObjectURL(file);
    setPreview(u);
    return () => URL.revokeObjectURL(u);
  }, [file]);
  return (
    <label
      onDragOver={(e) => {
        e.preventDefault();
        setOver(true);
      }}
      onDragLeave={() => setOver(false)}
      onDrop={(e) => {
        e.preventDefault();
        setOver(false);
        const f = e.dataTransfer.files?.[0];
        if (f && f.type.startsWith("video/")) onChange(f);
      }}
      className={`group relative flex min-h-36 cursor-pointer flex-col items-center justify-center gap-1 overflow-hidden rounded-2xl border-2 border-dashed p-4 text-center text-sm transition ${
        over ? "border-[var(--accent-2)] bg-[var(--accent-2)]/10" : file ? "border-[var(--accent)]/60 bg-[var(--accent)]/5" : "border-[var(--border)] hover:border-[var(--accent)]/60 hover:bg-white/[0.03]"
      }`}
    >
      {preview && <video src={preview} muted className="absolute inset-0 h-full w-full object-cover opacity-25" />}
      <span className="relative text-2xl transition group-hover:scale-110">{file ? "🎞️" : "⬆️"}</span>
      <span className="relative font-semibold">{label}</span>
      <span className="relative max-w-full truncate text-xs muted">{file ? file.name : hint}</span>
      <input type="file" accept="video/*" className="hidden" onChange={(e) => onChange(e.target.files?.[0] ?? null)} />
    </label>
  );
}

export default function Home() {
  const [demo, setDemo] = useState(!HF_SPACE);
  const [tab, setTab] = useState<Tab>("tournament");
  const [files, setFiles] = useState<(File | null)[]>([null, null, null]);
  const [labels, setLabels] = useState(["", "", ""]);
  const [single, setSingle] = useState<File | null>(null);
  const [result, setResult] = useState<AnalysisResult | null>(null);
  const [urls, setUrls] = useState<Record<string, string>>({});
  const [status, setStatus] = useState("");
  const [error, setError] = useState("");
  const [warn, setWarn] = useState<string[]>([]);
  const workRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    setError("");
    setWarn([]);
    setUrls({});
    setResult(demo ? (tab === "tournament" ? SAMPLE_TOURNAMENT : tab === "single" ? SAMPLE_SINGLE : null) : null);
  }, [demo, tab]);

  async function go() {
    setError("");
    setResult(null);
    try {
      const chosen = tab === "single" ? [single] : files;
      const list = chosen.filter((f): f is File => !!f);
      if (tab === "tournament" && list.length < 2) throw new Error("Choose at least two cuts.");
      if (tab === "single" && list.length < 1) throw new Error("Choose a video.");
      setWarn((await Promise.all(list.map(checkVideo))).filter((w): w is string => !!w));
      setStatus("Connecting…");
      const res =
        tab === "single"
          ? await analyzeSingle(list[0], setStatus)
          : await analyzeTournament(list, labels.slice(0, list.length).map((l, i) => l || `Cut ${"ABC"[i]}`), setStatus);
      setUrls(Object.fromEntries(list.map((f, i) => ["ABC"[i], URL.createObjectURL(f)])));
      setResult(res);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setStatus("");
    }
  }

  const start = (t: Tab) => {
    setTab(t);
    workRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
  };

  return (
    <>
      <div className="aurora" aria-hidden />
      <div className="grid-overlay" aria-hidden />
      <main className="mx-auto max-w-7xl space-y-8 px-4 py-6">
        <header className="flex flex-wrap items-center gap-4">
          <div className="mr-auto flex items-center gap-2">
            <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-gradient-to-br from-[#8b7bff] to-[#4fc3ff] text-lg shadow-[0_0_20px_rgba(139,123,255,0.5)]">
              🧠
            </span>
            <span className="text-xl font-bold tracking-tight">
              Neuro<span className="gradient-text">Cut</span>
            </span>
          </div>
          <label className="chip cursor-pointer py-1.5 text-sm">
            <input type="checkbox" checked={demo} onChange={(e) => setDemo(e.target.checked)} disabled={!HF_SPACE} />
            🎮 Demo Mode
          </label>
        </header>

        {/* Hero */}
        <section className="grid items-center gap-8 lg:grid-cols-[minmax(0,6fr)_minmax(0,5fr)]">
          <div className="fade-up space-y-5">
            <span className="chip">✨ Cognitive pre-testing for video</span>
            <h1 className="text-4xl font-black leading-[1.05] tracking-tight sm:text-5xl lg:text-6xl">
              See your video through <span className="gradient-text">your viewer&apos;s brain</span>.
            </h1>
            <p className="max-w-xl text-lg muted">
              NeuroCut simulates how an average viewer&apos;s brain responds to every second of your script or cut: where attention
              drops, where the message is lost, where it overloads. Then it tells you exactly what to change.
            </p>
            <div className="flex flex-wrap gap-3">
              <button onClick={() => start("tournament")} className="btn-primary px-5 py-3">
                🏆 Run an edit tournament
              </button>
              <button onClick={() => start("script")} className="btn-ghost px-5 py-3">
                📝 Test a script
              </button>
            </div>
            <div className="flex flex-wrap gap-x-6 gap-y-2 pt-2 text-sm muted">
              <span><b className="text-white">7</b> brain systems</span>
              <span><b className="text-white">5</b> viewer signals</span>
              <span><b className="text-white">2 s</b> resolution</span>
              <span><b className="text-white">$0</b> to try</span>
            </div>
          </div>
          <div className="relative">
            <div className="absolute inset-0 m-auto h-2/3 w-2/3 rounded-full bg-[var(--accent)]/25 blur-3xl" />
            <BrainMap idle className="relative" />
            <div className="relative mt-2 flex flex-wrap justify-center gap-1.5">
              {BRAIN_SYSTEMS.map((s) => (
                <span key={s.id} className="chip text-[11px]">
                  {s.emoji} {s.name}
                </span>
              ))}
            </div>
          </div>
        </section>

        {/* How it works */}
        <section className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {HOW.map((h, i) => (
            <div key={h.title} className="card fade-up relative p-4" style={{ animationDelay: `${i * 90}ms` }}>
              <div className="absolute right-4 top-3 text-4xl font-black text-white/5">{i + 1}</div>
              <div className="text-2xl">{h.emoji}</div>
              <div className="mt-2 font-semibold">{h.title}</div>
              <p className="text-sm muted">{h.text}</p>
            </div>
          ))}
        </section>

        <div ref={workRef} className="scroll-mt-4 space-y-5">
          <nav className="grid gap-3 sm:grid-cols-3" role="tablist">
            {TABS.map((t) => (
              <button
                key={t.id}
                role="tab"
                aria-selected={tab === t.id}
                onClick={() => setTab(t.id)}
                className={`card relative overflow-hidden p-4 text-left transition ${
                  tab === t.id ? "border-[var(--accent)] card-glow" : "opacity-70 hover:opacity-100"
                }`}
              >
                {tab === t.id && <div className="absolute inset-x-0 top-0 h-0.5 bg-gradient-to-r from-[#8b7bff] to-[#4fc3ff]" />}
                <div className="flex items-center gap-2 text-xs muted">
                  <span className="text-xl">{t.emoji}</span> Stage {t.step}
                </div>
                <div className="mt-1 text-lg font-semibold">{t.label}</div>
                <div className="text-xs muted">{t.blurb}</div>
              </button>
            ))}
          </nav>

          <EngineBanner result={result} demo={demo} />

          {tab === "script" ? (
            <ScriptPrevisTab key={String(demo)} demo={demo} />
          ) : (
            <>
              {!demo && (
                <section className="card space-y-4 p-5">
                  {tab === "tournament" ? (
                    <div className="grid gap-3 sm:grid-cols-3">
                      {[0, 1, 2].map((i) => (
                        <div key={i} className="space-y-2">
                          <FilePick
                            label={`Cut ${"ABC"[i]}${i === 2 ? " (optional)" : ""}`}
                            hint="Drop or choose MP4 / MOV / WebM, up to 90 s"
                            file={files[i]}
                            onChange={(f) => setFiles(files.map((x, j) => (j === i ? f : x)))}
                          />
                          <input
                            value={labels[i]}
                            onChange={(e) => setLabels(labels.map((x, j) => (j === i ? e.target.value : x)))}
                            placeholder={`Name it, e.g. "${["Fast hook", "Slow hook", "Music drop"][i]}"`}
                            className="w-full rounded-lg border border-[var(--border)] bg-black/30 px-3 py-2 text-sm outline-none focus:border-[var(--accent)]"
                          />
                        </div>
                      ))}
                    </div>
                  ) : (
                    <FilePick label="Your cut" hint="Drop or choose MP4 / MOV / WebM, up to 90 s" file={single} onChange={setSingle} />
                  )}
                  <div className="flex flex-wrap items-center gap-3">
                    <button onClick={go} disabled={!!status} className="btn-primary px-5 py-2.5">
                      {status ? "Analysing…" : tab === "tournament" ? "🏁 Start the tournament" : "🔬 Analyse my cut"}
                    </button>
                    <span className="text-xs muted">
                      🔒 Videos go straight to the analysis server, never through our API, and are compressed to 480p / 15 fps.
                    </span>
                  </div>
                  {warn.map((w) => (
                    <p key={w} className="text-xs text-[#f2c66d]">◆ {w}</p>
                  ))}
                  {error && <p className="text-sm text-[#ff6b6b]">▲ {error}</p>}
                </section>
              )}
              {status && <AnalysisLoader status={status} />}
              {!status && result && result.mode === "tournament" && <TournamentView result={result} videoUrls={urls} />}
              {!status && result && result.mode === "single" && <ResultsDeck result={result} variant={result.variants[0]} videoUrl={urls.A} />}
            </>
          )}
        </div>

        <footer className="border-t border-[var(--border)] pt-6 text-xs muted">
          NeuroCut predicts average, group-level brain responses with a model. It does not measure real viewers. Use it to compare
          options and find weak moments, not as a guarantee of performance. Non-commercial research preview.
        </footer>
      </main>
    </>
  );
}
