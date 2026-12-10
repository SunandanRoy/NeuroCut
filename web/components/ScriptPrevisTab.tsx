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
      <div className="card space-y-3 p-5">
        <div className="flex items-center justify-between">
          <div>
            <div className="text-[11px] font-semibold uppercase tracking-[0.18em] text-[var(--accent-2)]">Before you shoot</div>
            <label htmlFor="script" className="text-lg font-semibold">Paste your script and hear how it lands</label>
            <p className="text-xs muted">We record a scratch voiceover, build a storyboard animatic and run it through the simulated viewer.</p>
          </div>
          <span className={`text-xs tabular-nums ${words > MAX_WORDS ? "text-[#eb6263]" : "muted"}`}>
            {words}/{MAX_WORDS} words
          </span>
        </div>
        <textarea
          id="script"
          value={script}
          onChange={(e) => setScript(e.target.value)}
          rows={7}
          className="w-full rounded-xl border border-[var(--border)] bg-black/30 p-3 text-sm leading-relaxed outline-none transition focus:border-[var(--accent)] focus:shadow-[0_0_0_3px_rgba(155,140,255,0.2)]"
          placeholder="Hook, body, call to action…"
          readOnly={demo}
        />
        <div className="flex flex-wrap items-center gap-3">
          <select
            value={voice}
            onChange={(e) => setVoice(e.target.value)}
            className="rounded-lg border border-[var(--border)] bg-black/30 px-2 py-2 text-sm"
            disabled={demo}
          >
            {VOICES.map((v) => (
              <option key={v}>{v}</option>
            ))}
          </select>
          <button
            onClick={run}
            disabled={!!status || !words || words > MAX_WORDS}
            className="btn-primary px-5 py-2 text-sm"
          >
            {demo ? "▶ Show demo simulation" : status ? "Simulating…" : "🧠 Simulate viewer response"}
          </button>
          {demo && <span className="text-xs muted">Demo Mode: showing a pre-computed simulation.</span>}
        </div>
        {error && <p className="text-sm text-[#eb6263]">{error}</p>}
      </div>
      {status && <AnalysisLoader status={status} kind="script" />}
      {result && !status && <ResultsDeck result={result} variant={result.variants[0]} videoUrl={videoUrl} />}
    </div>
  );
}
