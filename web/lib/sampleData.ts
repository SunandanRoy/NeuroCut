// Pre-computed analyses for the $0 Demo Mode. Regenerate with
//   cd ml-worker && python scripts/export_samples.py
import raw from "./sampleData.json";
import type { AnalysisResult } from "./types";

const data = raw as unknown as Record<"single" | "tournament" | "script", AnalysisResult>;

export const SAMPLE_SINGLE = data.single;
export const SAMPLE_TOURNAMENT = data.tournament;
export const SAMPLE_SCRIPT = data.script;
export const SAMPLE_SCRIPT_TEXT = data.script.variants[0].script ?? "";
