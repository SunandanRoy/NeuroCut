"use client";
import { useEffect, useRef, useState } from "react";
import dynamic from "next/dynamic";
import { ArrowRight, Brain, Clapperboard, FileText, Info, Layers, Lock, ScanSearch, TriangleAlert, Upload, Wand2 } from "lucide-react";
import ScriptPrevisTab from "@/components/ScriptPrevisTab";
import TournamentView from "@/components/TournamentView";
import ResultsDeck from "@/components/ResultsDeck";
import AnalysisLoader from "@/components/AnalysisLoader";
import { HF_SPACE, analyzeSingle, analyzeTournament, checkVideo } from "@/lib/hfClient";
import { SAMPLE_SINGLE, SAMPLE_TOURNAMENT } from "@/lib/sampleData";
import type { AnalysisResult } from "@/lib/types";

const Brain3D = dynamic(() => import("@/components/Brain3D"), { ssr: false, loading: () => <div style={{ height: 360 }} /> });

type Tab = "script" | "tournament" | "single";
const TABS: { id: Tab; Icon: typeof FileText; label: string; blurb: string }[] = [
  { id: "script", Icon: FileText, label: "Script", blurb: "Test pacing and clarity before you shoot." },
  { id: "tournament", Icon: Layers, label: "Compare cuts", blurb: "Rank 2–3 edits of the same video." },
  { id: "single", Icon: ScanSearch, label: "Analyse a cut", blurb: "Find and fix the weak seconds in one video." },
];

const HOW = [
  { Icon: Upload, title: "Upload", text: "A script, or up to three cuts of 90 s or less." },
  { Icon: Brain, title: "Simulate", text: "A brain-encoding model predicts the average viewer's cortical response, second by second." },
  { Icon: Clapperboard, title: "Annotate", text: "Shots, on-screen objects, speech and five viewer signals on one timeline." },
  { Icon: Wand2, title: "Fix", text: "Flagged moments with cut instructions, rewrites and the projected score gain." },
];

function Notice({ result, demo }: { result: AnalysisResult | null; demo: boolean }) {
  const items: { warn?: boolean; text: string }[] = [];
  if (demo) items.push({ text: "Demo Mode: pre-computed sample results. Nothing is uploaded." });
  if (result?.engine.degraded) items.push({ warn: true, text: result.engine.note });
  if (result && !result.engine.is_neural)
    items.push({ text: `Engine: ${result.engine.name}, a feature-based estimate, not a neural brain model. Treat scores as directional.` });
  if (result?.engine.is_neural) items.push({ text: `Engine: ${result.engine.name}, a distilled brain-encoding model predicting average viewer responses.` });
  if (!items.length) return null;
  return (
    <div className="space-y-1.5">
      {items.map((m) => (
        <div
          key={m.text}
          className="flex items-start gap-2 rounded-lg border px-3 py-2 text-[13px]"
          style={{
            borderColor: m.warn ? "color-mix(in oklab, var(--status-medium) 35%, transparent)" : "var(--border)",
            background: m.warn ? "color-mix(in oklab, var(--status-medium) 8%, transparent)" : "var(--panel)",
          }}
        >
          {m.warn ? (
            <TriangleAlert size={14} className="mt-0.5 shrink-0 text-[var(--status-medium)]" />
          ) : (
            <Info size={14} className="mt-0.5 shrink-0 subtle" />
          )}
          <span className={m.warn ? "" : "muted"}>{m.text}</span>
        </div>
      ))}
    </div>
  );
}

function FileDrop({ label, file, onChange }: { label: string; file: File | null; onChange: (f: File | null) => void }) {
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
      className="relative flex h-36 cursor-pointer flex-col items-center justify-center gap-1 overflow-hidden rounded-lg border border-dashed text-center transition"
      style={{
        borderColor: over ? "var(--accent)" : file ? "var(--border-strong)" : "var(--border-strong)",
        background: over ? "color-mix(in oklab, var(--accent) 8%, transparent)" : "var(--panel-2)",
      }}
    >
      {preview && <video src={preview} muted className="absolute inset-0 h-full w-full object-cover opacity-30" />}
      <Upload size={18} className="relative subtle" />
      <span className="relative text-[13px] font-medium">{label}</span>
      <span className="relative max-w-[90%] truncate text-[12px] subtle">{file ? file.name : "Drop a file or click to browse · MP4, MOV, WebM · ≤ 90 s"}</span>
      <input type="file" accept="video/*" className="hidden" onChange={(e) => onChange(e.target.files?.[0] ?? null)} />
    </label>
  );
}

export default function Home() {
  const [demo, setDemo] = useState(!HF_SPACE);
  const [tab, setTab] = useState<Tab>("single");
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
      setStatus("Connecting");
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
      <div className="page-glow" aria-hidden />
      <header className="sticky top-0 z-40 border-b border-[var(--border)] bg-[var(--bg)]/80 backdrop-blur">
        <div className="mx-auto flex h-14 max-w-7xl items-center gap-6 px-4">
          <a href="#" className="flex items-center gap-2 font-semibold tracking-tight">
            <svg width="22" height="22" viewBox="0 0 24 24" aria-hidden>
              <rect x="1" y="1" width="22" height="22" rx="6" fill="#ededef" />
              <path d="M7 16V8l5 6 5-6v8" stroke="#0b0b0d" strokeWidth="2" fill="none" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
            NeuroCut
          </a>
          <nav className="hidden items-center gap-1 md:flex">
            {TABS.map((t) => (
              <button
                key={t.id}
                onClick={() => start(t.id)}
                className={`btn btn-sm ${tab === t.id ? "" : "btn-quiet"}`}
                style={tab === t.id ? { background: "var(--panel-2)" } : undefined}
              >
                {t.label}
              </button>
            ))}
          </nav>
          <label className="ml-auto flex cursor-pointer items-center gap-2 text-[13px] muted" title={HF_SPACE ? "" : "No analysis server configured"}>
            <span>Demo Mode</span>
            <button
              role="switch"
              aria-checked={demo}
              disabled={!HF_SPACE}
              onClick={() => setDemo((d) => !d)}
              className="relative h-5 w-9 rounded-full transition disabled:opacity-50"
              style={{ background: demo ? "var(--text-primary)" : "var(--panel-3)", border: "1px solid var(--border-strong)" }}
            >
              <span
                className="absolute top-0.5 h-3.5 w-3.5 rounded-full transition-all"
                style={{ left: demo ? 18 : 2, background: demo ? "#0b0b0d" : "var(--text-secondary)" }}
              />
            </button>
          </label>
        </div>
      </header>

      <main className="mx-auto max-w-7xl space-y-14 px-4 pb-16 pt-10">
        <section className="grid items-center gap-10 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
          <div className="fade-in space-y-6">
            <div className="eyebrow">Cognitive pre-testing for video</div>
            <h1 className="text-4xl font-semibold leading-[1.08] tracking-tight sm:text-5xl">
              Know how viewers will respond before you publish.
            </h1>
            <p className="max-w-xl text-[16px] leading-relaxed muted">
              NeuroCut predicts the average viewer&apos;s brain response to every second of your script or cut. It shows
              where attention drops, where the message is lost and where it overloads, then tells you what to change.
            </p>
            <div className="flex flex-wrap gap-2">
              <button onClick={() => start("single")} className="btn btn-primary btn-lg">
                Analyse a video <ArrowRight size={15} />
              </button>
              <button onClick={() => start("tournament")} className="btn btn-lg">
                Compare cuts
              </button>
            </div>
            <dl className="grid max-w-lg grid-cols-4 gap-4 border-t border-[var(--border)] pt-5">
              {[
                ["20,484", "cortical points"],
                ["7", "brain systems"],
                ["5", "viewer signals"],
                ["2 s", "resolution"],
              ].map(([n, l]) => (
                <div key={l}>
                  <dt className="num text-xl font-semibold">{n}</dt>
                  <dd className="text-[12px] subtle">{l}</dd>
                </div>
              ))}
            </dl>
          </div>
          <div className="panel relative overflow-hidden">
            <Brain3D idle autoRotate height={380} />
            <div className="flex items-center justify-between border-t border-[var(--border)] px-4 py-2 text-[12px] subtle">
              <span>Cortical surface · fsaverage5</span>
              <span>Drag to rotate</span>
            </div>
          </div>
        </section>

        <section className="grid gap-px overflow-hidden rounded-xl border border-[var(--border)] bg-[var(--border)] sm:grid-cols-2 lg:grid-cols-4">
          {HOW.map((h, i) => (
            <div key={h.title} className="bg-[var(--panel)] p-5">
              <div className="flex items-center justify-between">
                <h.Icon size={18} className="muted" />
                <span className="num text-[12px] subtle">0{i + 1}</span>
              </div>
              <div className="mt-4 text-[14px] font-medium">{h.title}</div>
              <p className="mt-1 text-[13px] muted">{h.text}</p>
            </div>
          ))}
        </section>

        <div ref={workRef} className="scroll-mt-20 space-y-4">
          <div className="grid gap-2 sm:grid-cols-3" role="tablist">
            {TABS.map((t) => (
              <button
                key={t.id}
                role="tab"
                aria-selected={tab === t.id}
                onClick={() => setTab(t.id)}
                className="panel flex items-start gap-3 p-4 text-left transition"
                style={tab === t.id ? { borderColor: "var(--text-secondary)", background: "var(--panel-2)" } : undefined}
              >
                <t.Icon size={18} className={tab === t.id ? "" : "subtle"} />
                <div>
                  <div className="text-[14px] font-medium">{t.label}</div>
                  <div className="text-[13px] muted">{t.blurb}</div>
                </div>
              </button>
            ))}
          </div>

          <Notice result={result} demo={demo} />

          {tab === "script" ? (
            <ScriptPrevisTab key={String(demo)} demo={demo} />
          ) : (
            <>
              {!demo && (
                <section className="panel space-y-4 p-4">
                  {tab === "tournament" ? (
                    <div className="grid gap-3 sm:grid-cols-3">
                      {[0, 1, 2].map((i) => (
                        <div key={i} className="space-y-2">
                          <FileDrop
                            label={`Cut ${"ABC"[i]}${i === 2 ? " (optional)" : ""}`}
                            file={files[i]}
                            onChange={(f) => setFiles(files.map((x, j) => (j === i ? f : x)))}
                          />
                          <input
                            value={labels[i]}
                            onChange={(e) => setLabels(labels.map((x, j) => (j === i ? e.target.value : x)))}
                            placeholder={`Name, e.g. "${["Fast hook", "Slow hook", "Music drop"][i]}"`}
                            className="field"
                          />
                        </div>
                      ))}
                    </div>
                  ) : (
                    <FileDrop label="Your video" file={single} onChange={setSingle} />
                  )}
                  <div className="flex flex-wrap items-center gap-3">
                    <button onClick={go} disabled={!!status} className="btn btn-primary btn-lg">
                      {status ? "Analysing…" : tab === "tournament" ? "Compare cuts" : "Analyse video"}
                    </button>
                    <span className="flex items-center gap-1.5 text-[12px] subtle">
                      <Lock size={12} /> Files go straight to the analysis server, never through our API.
                    </span>
                  </div>
                  {warn.map((w) => (
                    <p key={w} className="flex items-center gap-1.5 text-[12px] text-[var(--status-medium)]">
                      <TriangleAlert size={12} /> {w}
                    </p>
                  ))}
                  {error && (
                    <p className="flex items-center gap-1.5 text-[13px] text-[var(--status-high)]">
                      <TriangleAlert size={13} /> {error}
                    </p>
                  )}
                </section>
              )}
              {status && <AnalysisLoader status={status} />}
              {!status && result?.mode === "tournament" && <TournamentView result={result} videoUrls={urls} />}
              {!status && result?.mode === "single" && <ResultsDeck result={result} variant={result.variants[0]} videoUrl={urls.A} />}
            </>
          )}
        </div>
      </main>

      <footer className="border-t border-[var(--border)]">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-3 px-4 py-6 text-[12px] subtle">
          <span>
            NeuroCut predicts average, group-level brain responses with a model. It does not measure real viewers. Non-commercial
            research preview.
          </span>
          <span>Cortex: fsaverage5 (FreeSurfer) · Networks: Schaefer 2018 / Yeo-7</span>
        </div>
      </footer>
    </>
  );
}
