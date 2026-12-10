"use client";
import { useState } from "react";
import TimelinePlayer, { type SeekRequest } from "./TimelinePlayer";
import FixerPanel from "./FixerPanel";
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
  const [seek, setSeek] = useState<SeekRequest | null>(null);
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
      <div className="card space-y-3 p-4">
        <div className="flex items-center justify-between">
          <label htmlFor="script" className="text-sm font-medium">Paste your script (before you shoot)</label>
          <span className={`text-xs tabular-nums ${words > MAX_WORDS ? "text-[#eb6263]" : "muted"}`}>
            {words}/{MAX_WORDS} words
          </span>
        </div>
        <textarea
          id="script"
          value={script}
          onChange={(e) => setScript(e.target.value)}
          rows={7}
          className="w-full rounded-lg border border-[var(--border)] bg-[var(--surface-2)] p-3 text-sm outline-none focus:border-[var(--accent)]"
          placeholder="Hook, body, call to action…"
          readOnly={demo}
        />
        <div className="flex flex-wrap items-center gap-3">
          <select
            value={voice}
            onChange={(e) => setVoice(e.target.value)}
            className="rounded-md border border-[var(--border)] bg-[var(--surface-2)] px-2 py-1.5 text-sm"
            disabled={demo}
          >
            {VOICES.map((v) => (
              <option key={v}>{v}</option>
            ))}
          </select>
          <button
            onClick={run}
            disabled={!!status || !words || words > MAX_WORDS}
            className="rounded-md bg-[var(--accent)] px-4 py-1.5 text-sm font-medium text-black disabled:opacity-50"
          >
            {demo ? "Show demo simulation" : status ? "Simulating…" : "Simulate viewer response"}
          </button>
          {status && <span className="text-xs muted">{status}</span>}
          {demo && <span className="text-xs muted">Demo Mode: showing a pre-computed simulation.</span>}
        </div>
        {error && <p className="text-sm text-[#eb6263]">{error}</p>}
      </div>
      {result && (
        <>
          <TimelinePlayer variant={result.variants[0]} videoUrl={videoUrl} seek={seek} />
          <FixerPanel result={result} variant={result.variants[0]} onJump={(t) => setSeek({ t, nonce: Date.now() })} />
        </>
      )}
    </div>
  );
}
