// Mirrors ml-worker/pipeline.py (schema_version 1.0). Keep in sync.
export const METRICS = [
  "attention",
  "comprehension",
  "cognitive_load",
  "emotional_salience",
  "av_sync",
] as const;
export type MetricKey = (typeof METRICS)[number];

export const METRIC_LABELS: Record<MetricKey, string> = {
  attention: "Attention",
  comprehension: "Comprehension",
  cognitive_load: "Cognitive Load",
  emotional_salience: "Emotional Salience",
  av_sync: "A/V Synchrony",
};

export const METRIC_HELP: Record<MetricKey, string> = {
  attention: "Dorsal + ventral attention networks. Drops mean viewers are drifting.",
  comprehension: "Default-mode (narrative/semantic integration). Low = the message isn't landing.",
  cognitive_load: "Fronto-parietal control. Spikes = too much to process at once.",
  emotional_salience: "Limbic + salience networks. Arousal and emotional pull.",
  av_sync: "How tightly visual and auditory cortex move together. Low = picture and sound feel disconnected.",
};

export type EventType = "attention_drop" | "overload_spike" | "av_decouple" | "comprehension_dead_zone";
export type Severity = "high" | "medium" | "low";

export interface FlaggedEvent {
  id: string;
  type: EventType;
  metric: MetricKey;
  start_s: number;
  end_s: number;
  peak_s: number;
  value: number;
  baseline: number;
  severity: Severity;
  magnitude: number;
  transcript_context: string[];
}

export interface Summary extends Record<MetricKey, number> {
  hook_score: number;
  neuro_score: number;
}

export interface Variant {
  id: string;
  label: string;
  duration_s: number;
  times: number[];
  metrics: Record<MetricKey, number[]>;
  summary: Summary;
  flagged_events: FlaggedEvent[];
  transcript: { text: string; start: number; end: number }[];
  truncated?: boolean;
  original_duration_s?: number;
  tts_engine?: string;
  script?: string;
}

export interface RankingRow {
  id: string;
  rank: number;
  neuro_score: number;
  lift: number;
  hook_score: number;
}

export interface Engine {
  name: string;
  space: string;
  is_neural: boolean;
  requires_gpu: boolean;
  licence: string;
  degraded: boolean;
  note: string;
}

export interface AnalysisResult {
  schema_version: string;
  mode: "single" | "tournament" | "script";
  engine: Engine;
  variants: Variant[];
  ranking: RankingRow[] | null;
  winner: string | null;
}

export interface FixCard {
  event_id: string;
  title: string;
  diagnosis: string;
  cut_instruction: string;
  script_rewrite: string;
  target_words: number;
}

export interface DiagnoseRequest {
  mode: AnalysisResult["mode"];
  variant_label: string;
  duration_s: number;
  words_per_second: number;
  events: FlaggedEvent[];
}

export interface DiagnoseResponse {
  provider: "gemini" | "groq" | "rules";
  cards: FixCard[];
}
