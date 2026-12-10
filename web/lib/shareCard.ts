// Exports: a 1200x675 summary image (Canvas API, no deps), CSV and JSON.
import { METRICS, METRIC_LABELS, type AnalysisResult, type Engine, type Variant } from "./types";
import { editStats, findings, rating } from "./insights";

const SLOT = ["#338ced", "#e76624", "#00a888", "#d28e05", "#e24d8b"];
const FONT = "'Geist', ui-sans-serif, system-ui, -apple-system, 'Segoe UI', sans-serif";

export async function renderShareCard(v: Variant, engine: Engine): Promise<Blob> {
  const W = 1200, H = 675;
  const c = document.createElement("canvas");
  c.width = W;
  c.height = H;
  const g = c.getContext("2d")!;
  const font = (w: number, s: number) => `${w} ${s}px ${FONT}`;

  g.fillStyle = "#09090b";
  g.fillRect(0, 0, W, H);
  g.strokeStyle = "#24242b";
  g.strokeRect(24.5, 24.5, W - 49, H - 49);

  g.fillStyle = "#6e6e78";
  g.font = font(500, 15);
  g.fillText("NEUROCUT · PRE-TEST REPORT", 56, 76);
  g.fillStyle = "#ededef";
  g.font = font(600, 40);
  g.fillText(v.label.slice(0, 40), 56, 128);
  g.fillStyle = "#a1a1aa";
  g.font = font(400, 18);
  const st = editStats(v);
  g.fillText(`${Math.round(v.duration_s)} s · ${st.shots} shots · ${v.flagged_events.length} flagged moments`, 56, 160);

  // Score block
  const r = rating(v.summary.neuro_score);
  g.fillStyle = "#6e6e78";
  g.font = font(500, 14);
  g.fillText("NEUROSCORE", 56, 230);
  g.fillStyle = "#ededef";
  g.font = font(600, 96);
  g.fillText(v.summary.neuro_score.toFixed(1), 50, 320);
  g.font = font(500, 20);
  g.fillStyle = r.tone === "good" ? "#30a46c" : r.tone === "bad" ? "#e5484d" : r.tone === "warn" ? "#f5a524" : "#a1a1aa";
  g.fillText(`${r.label}  (typical ≈ 45)`, 56, 356);
  g.fillStyle = "#a1a1aa";
  g.font = font(400, 18);
  g.fillText(`Hook, first 6 s: ${Math.round(v.summary.hook_score)}`, 56, 392);

  // Metric bars
  let y = 230;
  METRICS.forEach((m, i) => {
    const val = v.summary[m];
    g.fillStyle = "#ededef";
    g.font = font(500, 18);
    g.fillText(METRIC_LABELS[m], 470, y);
    g.textAlign = "right";
    g.fillText(String(Math.round(val)), W - 56, y);
    g.textAlign = "left";
    g.fillStyle = "#1e1e23";
    g.beginPath();
    g.roundRect(470, y + 12, W - 526, 8, 4);
    g.fill();
    g.fillStyle = SLOT[i];
    g.beginPath();
    g.roundRect(470, y + 12, ((W - 526) * Math.max(1, Math.min(100, val))) / 100, 8, 4);
    g.fill();
    y += 56;
  });

  // Top finding
  const f = findings(v)[0];
  if (f) {
    g.fillStyle = "#6e6e78";
    g.font = font(500, 14);
    g.fillText("TOP FINDING", 56, 470);
    g.fillStyle = "#ededef";
    g.font = font(600, 22);
    g.fillText(f.title, 56, 502);
    g.fillStyle = "#a1a1aa";
    g.font = font(400, 17);
    wrap(g, f.detail, 56, 532, 1080, 24);
  }

  g.fillStyle = "#6e6e78";
  g.font = font(400, 14);
  g.fillText(
    `${engine.is_neural ? `Neural engine (${engine.name})` : `Feature-based engine (${engine.name}), not neural`} · Predicted average response, not measured viewers`,
    56,
    H - 52,
  );
  return new Promise((res, rej) => c.toBlob((b) => (b ? res(b) : rej(new Error("Could not render image"))), "image/png"));
}

function wrap(g: CanvasRenderingContext2D, text: string, x: number, y: number, max: number, lh: number) {
  let line = "";
  for (const word of text.split(" ")) {
    const t = line ? `${line} ${word}` : word;
    if (g.measureText(t).width > max && line) {
      g.fillText(line, x, y);
      line = word;
      y += lh;
    } else line = t;
  }
  if (line) g.fillText(line, x, y);
}

export function toCSV(v: Variant): string {
  const head = ["time_s", ...METRICS, "motion", "loudness", "speech_rate", "top_object"];
  const rows = v.times.map((t, i) => {
    const obj = (v.objects ?? []).filter((o) => o.t <= t + 0.01).pop()?.labels[0]?.name ?? "";
    return [
      t,
      ...METRICS.map((m) => v.metrics[m][i]),
      v.scene?.motion[i] ?? "",
      v.scene?.loudness[i] ?? "",
      v.scene?.speech_rate[i] ?? "",
      `"${obj.replace(/"/g, "'")}"`,
    ].join(",");
  });
  return [head.join(","), ...rows].join("\n");
}

export function download(name: string, data: Blob | string, type = "text/plain") {
  const blob = typeof data === "string" ? new Blob([data], { type }) : data;
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}

export const slug = (s: string) => s.replace(/\W+/g, "-").replace(/^-|-$/g, "").toLowerCase() || "video";

export function exportJSON(result: AnalysisResult, v: Variant) {
  download(`neurocut-${slug(v.label)}.json`, JSON.stringify({ ...result, variants: [v] }, null, 2), "application/json");
}
