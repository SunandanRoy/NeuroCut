"use client";
// Browser -> Hugging Face Space. Videos NEVER go through Vercel (PRD §4).
import { Client, handle_file } from "@gradio/client";
import type { AnalysisResult } from "./types";

export const HF_SPACE = process.env.NEXT_PUBLIC_HF_SPACE ?? "";
export const DAILY_GPU_RUNS = Number(process.env.NEXT_PUBLIC_DAILY_GPU_RUNS ?? 4);
export const MAX_DURATION_S = 90;
export const MAX_FILE_MB = 500;

const CACHE_PREFIX = "neurocut:v1:";
const CACHE_INDEX = `${CACHE_PREFIX}index`;
const CACHE_MAX = 15;
const QUOTA_KEY = "neurocut:gpu-runs";

let clientPromise: Promise<Client> | null = null;
function client(): Promise<Client> {
  if (!HF_SPACE) throw new Error("NEXT_PUBLIC_HF_SPACE is not configured. Use Demo Mode.");
  clientPromise ??= Client.connect(HF_SPACE);
  return clientPromise;
}

// ------------------------------------------------------------------ hashing
export async function sha256(data: Blob | string): Promise<string> {
  const buf = typeof data === "string" ? new TextEncoder().encode(data) : await data.arrayBuffer();
  const digest = await crypto.subtle.digest("SHA-256", buf);
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, "0")).join("");
}

// -------------------------------------------------------------------- cache
function cacheGet(key: string): AnalysisResult | null {
  try {
    const raw = localStorage.getItem(CACHE_PREFIX + key);
    return raw ? (JSON.parse(raw) as AnalysisResult) : null;
  } catch {
    return null;
  }
}

function cacheSet(key: string, value: AnalysisResult) {
  try {
    const index: string[] = JSON.parse(localStorage.getItem(CACHE_INDEX) ?? "[]").filter((k: string) => k !== key);
    index.push(key);
    while (index.length > CACHE_MAX) localStorage.removeItem(CACHE_PREFIX + index.shift()!);
    localStorage.setItem(CACHE_PREFIX + key, JSON.stringify(value));
    localStorage.setItem(CACHE_INDEX, JSON.stringify(index));
  } catch {
    /* storage full or disabled: caching is best-effort */
  }
}

// -------------------------------------------------------------------- quota
const today = () => new Date().toISOString().slice(0, 10);

export function gpuRunsToday(): number {
  try {
    const q = JSON.parse(localStorage.getItem(QUOTA_KEY) ?? "{}");
    return q.day === today() ? Number(q.runs) || 0 : 0;
  } catch {
    return 0;
  }
}

function recordRun(result: AnalysisResult) {
  if (!result.engine.requires_gpu || result.engine.degraded) return;
  localStorage.setItem(QUOTA_KEY, JSON.stringify({ day: today(), runs: gpuRunsToday() + 1 }));
}

// -------------------------------------------------------------- validation
export function videoDuration(file: File): Promise<number> {
  return new Promise((resolve) => {
    const url = URL.createObjectURL(file);
    const v = document.createElement("video");
    v.preload = "metadata";
    v.onloadedmetadata = () => {
      URL.revokeObjectURL(url);
      resolve(v.duration);
    };
    v.onerror = () => {
      URL.revokeObjectURL(url);
      resolve(NaN);
    };
    v.src = url;
  });
}

export async function checkVideo(file: File): Promise<string | null> {
  if (file.size > MAX_FILE_MB * 1024 * 1024) return `${file.name} is larger than ${MAX_FILE_MB} MB.`;
  const d = await videoDuration(file);
  if (Number.isFinite(d) && d > MAX_DURATION_S)
    return `${file.name} is ${Math.round(d)} s; only the first ${MAX_DURATION_S} s will be analysed.`;
  return null;
}

// ---------------------------------------------------------------- calling
type Status = (msg: string) => void;

async function run(endpoint: string, payload: Record<string, unknown>, onStatus?: Status): Promise<unknown[]> {
  const c = await client();
  onStatus?.("Uploading to the analysis server…");
  const job = c.submit(endpoint, payload);
  for await (const ev of job) {
    if (ev.type === "status") {
      const s = ev as { stage?: string; position?: number; message?: string };
      if (s.stage === "error") throw new Error(s.message || "Analysis failed.");
      if (s.position != null && s.position > 0) onStatus?.(`In queue (position ${s.position})…`);
      else if (s.stage === "pending") onStatus?.("Analysing (compressing → transcribing → encoding)…");
    } else if (ev.type === "data") {
      return (ev as { data: unknown[] }).data;
    }
  }
  throw new Error("No result returned.");
}

async function cached(key: string, fn: () => Promise<AnalysisResult>): Promise<AnalysisResult> {
  const hit = cacheGet(key);
  if (hit) return hit;
  const res = await fn();
  cacheSet(key, res);
  recordRun(res);
  return res;
}

export async function analyzeSingle(file: File, onStatus?: Status): Promise<AnalysisResult> {
  const key = `single:${HF_SPACE}:${await sha256(file)}`;
  return cached(key, async () => (await run("/analyze_single", { video: handle_file(file) }, onStatus))[0] as AnalysisResult);
}

export async function analyzeTournament(files: File[], labels: string[], onStatus?: Status): Promise<AnalysisResult> {
  const hashes = await Promise.all(files.map((f) => sha256(f)));
  const key = `tournament:${HF_SPACE}:${await sha256(hashes.join("|") + "|" + labels.join("|"))}`;
  return cached(key, async () => {
    const [a, b, c] = files;
    const data = await run(
      "/analyze_tournament",
      { video_a: handle_file(a), video_b: handle_file(b), video_c: c ? handle_file(c) : null, labels: labels.join(", ") },
      onStatus,
    );
    return data[0] as AnalysisResult;
  });
}

export async function simulateScript(
  script: string,
  voice: string,
  onStatus?: Status,
): Promise<{ result: AnalysisResult; videoUrl: string | null }> {
  const data = await run("/simulate_script", { script, voice }, onStatus);
  const result = data[0] as AnalysisResult;
  const video = data[1] as { url?: string; video?: { url?: string } } | null;
  recordRun(result);
  return { result, videoUrl: video?.url ?? video?.video?.url ?? null };
}
