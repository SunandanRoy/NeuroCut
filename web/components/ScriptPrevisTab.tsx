"use client";
import { useState } from "react";
import ResultsDeck from "./ResultsDeck";
import AnalysisLoader from "./AnalysisLoader";
import { simulateScript } from "@/lib/hfClient";
import { SAMPLE_SCRIPT, SAMPLE_SCRIPT_TEXT } from "@/lib/sampleData";
import type { AnalysisResult } from "@/lib/types";

const VOICES = ["en-US-AriaNeural", "en-US-GuyNeural", "en-GB-SoniaNeural", "en-IN-NeerjaNeural", "en-AU-NatashaNeural"];
const MAX_WORDS = 250;

export default function ScriptPrevisTab({ demo }: { demo: boolean }) {
  const [script, setScript] = useState(demo ? SAMPLE_SCRIPT_TEXT : "");
  const [voice, setVoice] = useState(VOICES[0]);
  const [result, setResult] = useState<AnalysisResult | null>(demo ? SAMPLE_SCRIPT : null);
  const [videoUrl, setVideoUrl] = useState<string | null>(null);
  const [status, setStatus] = useState("");
  const [error, setError] = useState("");
  const words = script.trim() ? script.trim().split(/\s+/).length : 0;

  async function run() {
    setError("");
    if (demo) {
      setResult(SAMPLE_SCRIPT);
      return;
    }
    setStatus("Generating scratch voiceover and storyboard…");
    try {
      const r = await simulateScript(script, voice, setStatus);
      setResult(r.result);
      setVideoUrl(r.videoUrl);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setStatus("");
    }
  }

  return (
    <div className="space-y-4">
      <section className="panel">
        <div className="flex flex-wrap items-start justify-between gap-3 border-b border-[var(--border)] px-4 py-3">
          <div>
            <div className="eyebrow">Script</div>
            <label htmlFor="script" className="text-[15px] font-semibold tracking-tight">Test a script before you shoot</label>
            <p className="mt-0.5 text-[13px] muted">
              We synthesise a scratch voiceover, build a storyboard animatic and run it through the simulated viewer. Best for
              pacing and clarity; visuals are placeholders.
            </p>
          </div>
          <span className={`num text-[12px] ${words > MAX_WORDS ? "text-[var(--status-high)]" : "subtle"}`}>
            {words} / {MAX_WORDS} words
          </span>
        </div>
        <div className="space-y-3 p-4">
          <textarea
            id="script"
            value={script}
            onChange={(e) => setScript(e.target.value)}
            rows={7}
            className="field leading-relaxed"
            placeholder="Hook, body, call to action…"
            readOnly={demo}
          />
          <div className="flex flex-wrap items-center gap-2">
            <select value={voice} onChange={(e) => setVoice(e.target.value)} className="field w-auto" disabled={demo} aria-label="Voice">
              {VOICES.map((v) => (
                <option key={v}>{v}</option>
              ))}
            </select>
            <button onClick={run} disabled={!!status || !words || words > MAX_WORDS} className="btn btn-primary btn-lg">
              {demo ? "Show sample simulation" : status ? "Simulating…" : "Simulate viewer response"}
            </button>
            {demo && <span className="text-[12px] subtle">Demo Mode: pre-computed sample.</span>}
          </div>
          {error && <p className="text-[13px] text-[var(--status-high)]">{error}</p>}
        </div>
      </section>
      {status && <AnalysisLoader status={status} kind="script" />}
      {result && !status && <ResultsDeck result={result} variant={result.variants[0]} videoUrl={videoUrl} />}
    </div>
  );
}
