"use client";
import { useEffect, useState } from "react";
import ScriptPrevisTab from "@/components/ScriptPrevisTab";
import TournamentView from "@/components/TournamentView";
import TimelinePlayer, { type SeekRequest } from "@/components/TimelinePlayer";
import FixerPanel from "@/components/FixerPanel";
import { DAILY_GPU_RUNS, HF_SPACE, analyzeSingle, analyzeTournament, checkVideo, gpuRunsToday } from "@/lib/hfClient";
import { SAMPLE_SINGLE, SAMPLE_TOURNAMENT } from "@/lib/sampleData";
import type { AnalysisResult } from "@/lib/types";

type Tab = "script" | "tournament" | "single";
const TABS: { id: Tab; step: string; label: string; blurb: string }[] = [
  { id: "script", step: "1", label: "Script Simulator", blurb: "Test pacing and clarity before you shoot." },
  { id: "tournament", step: "2", label: "Edit Tournament", blurb: "Upload 2–3 cuts; we rank them by relative lift." },
  { id: "single", step: "3", label: "Cut Fixer", blurb: "Find the weak moments in one cut and get fixes." },
];

function EngineBanner({ result, demo }: { result: AnalysisResult | null; demo: boolean }) {
  const [runs, setRuns] = useState(0);
  useEffect(() => setRuns(gpuRunsToday()), [result]);
  const msgs: string[] = [];
  if (demo) msgs.push("Demo Mode: pre-computed results, no uploads, no GPU used.");
  if (result?.engine.degraded) msgs.push(result.engine.note);
  if (result && !result.engine.is_neural)
    msgs.push(`Engine: ${result.engine.name}. A fast stimulus-feature proxy, not a neural brain model. Treat scores as directional.`);
  if (!demo && runs > 0) msgs.push(`${runs}/${DAILY_GPU_RUNS} free GPU analyses used today on this browser.`);
  if (!msgs.length) return null;
  return (
    <div className="rounded-lg border border-[#d28e05]/40 bg-[#d28e05]/10 px-4 py-2 text-xs text-[#f2c66d]">
      {msgs.map((m) => (
        <p key={m}>{m}</p>
      ))}
    </div>
  );
}

function FilePick({ label, file, onChange }: { label: string; file: File | null; onChange: (f: File | null) => void }) {
  return (
    <label className="card flex cursor-pointer flex-col gap-1 p-3 text-sm hover:border-[var(--accent)]">
      <span className="font-medium">{label}</span>
      <span className="truncate text-xs muted">{file ? file.name : "Choose MP4 / MOV / WebM (≤ 90 s)"}</span>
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
  const [seek, setSeek] = useState<SeekRequest | null>(null);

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

  const current = TABS.find((t) => t.id === tab)!;

  return (
    <main className="mx-auto max-w-7xl space-y-6 px-4 py-6">
      <header className="flex flex-wrap items-center gap-4">
        <div className="mr-auto">
          <h1 className="text-2xl font-semibold tracking-tight">
            Neuro<span className="text-[var(--accent)]">Cut</span>
          </h1>
          <p className="text-sm muted">Pre-test scripts and cuts against a simulated viewer, then fix what doesn&apos;t land.</p>
        </div>
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" checked={demo} onChange={(e) => setDemo(e.target.checked)} disabled={!HF_SPACE} />
          Zero-GPU Demo Mode
        </label>
      </header>

      <EngineBanner result={result} demo={demo} />

      <nav className="grid gap-2 sm:grid-cols-3" role="tablist">
        {TABS.map((t) => (
          <button
            key={t.id}
            role="tab"
            aria-selected={tab === t.id}
            onClick={() => setTab(t.id)}
            className={`card p-3 text-left transition ${tab === t.id ? "border-[var(--accent)]" : "opacity-70 hover:opacity-100"}`}
          >
            <div className="text-xs muted">Stage {t.step}</div>
            <div className="font-medium">{t.label}</div>
            <div className="text-xs muted">{t.blurb}</div>
          </button>
        ))}
      </nav>

      {tab === "script" ? (
        <ScriptPrevisTab key={String(demo)} demo={demo} />
      ) : (
        <>
          {!demo && (
            <section className="card space-y-3 p-4">
              <h2 className="text-sm font-medium">{current.label}</h2>
              {tab === "tournament" ? (
                <div className="grid gap-3 sm:grid-cols-3">
                  {[0, 1, 2].map((i) => (
                    <div key={i} className="space-y-2">
                      <FilePick
                        label={`Cut ${"ABC"[i]}${i === 2 ? " (optional)" : ""}`}
                        file={files[i]}
                        onChange={(f) => setFiles(files.map((x, j) => (j === i ? f : x)))}
                      />
                      <input
                        value={labels[i]}
                        onChange={(e) => setLabels(labels.map((x, j) => (j === i ? e.target.value : x)))}
                        placeholder={`Label, e.g. "${["Fast hook", "Slow hook", "Music drop"][i]}"`}
                        className="w-full rounded-md border border-[var(--border)] bg-[var(--surface-2)] px-2 py-1 text-sm"
                      />
                    </div>
                  ))}
                </div>
              ) : (
                <FilePick label="Your cut" file={single} onChange={setSingle} />
              )}
              <div className="flex items-center gap-3">
                <button
                  onClick={go}
                  disabled={!!status}
                  className="rounded-md bg-[var(--accent)] px-4 py-1.5 text-sm font-medium text-black disabled:opacity-50"
                >
                  {status ? "Analysing…" : tab === "tournament" ? "Run tournament" : "Analyse cut"}
                </button>
                {status && <span className="text-xs muted">{status}</span>}
              </div>
              <p className="text-xs muted">
                Videos upload straight to the analysis server (never through our API) and are compressed to 480p / 15 fps / 90 s.
                A whole tournament uses one GPU run. Results are cached in this browser.
              </p>
              {warn.map((w) => (
                <p key={w} className="text-xs text-[#f2c66d]">{w}</p>
              ))}
              {error && <p className="text-sm text-[#eb6263]">{error}</p>}
            </section>
          )}
          {result && result.mode === "tournament" && <TournamentView result={result} videoUrls={urls} />}
          {result && result.mode === "single" && (
            <>
              <TimelinePlayer variant={result.variants[0]} videoUrl={urls.A} seek={seek} />
              <FixerPanel result={result} variant={result.variants[0]} onJump={(t) => setSeek({ t, nonce: Date.now() })} />
            </>
          )}
        </>
      )}

      <footer className="pt-6 text-xs muted">
        NeuroCut predicts average group-level brain responses from a model, not real viewers. Use it to compare options and find
        weak moments, not as a guarantee of performance.
      </footer>
    </main>
  );
}
