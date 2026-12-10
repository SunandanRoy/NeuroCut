// Renders a shareable 1080x1350 score card with the Canvas API (no deps).
import { METRICS, METRIC_LABELS, type Engine, type Variant } from "./types";
import { badges, grade, persona } from "./insights";

const SLOT = ["#338ced", "#e76624", "#00a888", "#d28e05", "#e24d8b"];

export async function renderShareCard(v: Variant, engine: Engine): Promise<Blob> {
  const W = 1080, H = 1350;
  const c = document.createElement("canvas");
  c.width = W;
  c.height = H;
  const g = c.getContext("2d")!;

  const bg = g.createLinearGradient(0, 0, W, H);
  bg.addColorStop(0, "#120e2e");
  bg.addColorStop(0.55, "#0a0818");
  bg.addColorStop(1, "#1d0c26");
  g.fillStyle = bg;
  g.fillRect(0, 0, W, H);
  for (const [x, y, r, col] of [
    [180, 220, 420, "rgba(124,92,255,0.35)"],
    [920, 260, 380, "rgba(40,190,255,0.22)"],
    [800, 1150, 460, "rgba(255,80,170,0.2)"],
  ] as const) {
    const rg = g.createRadialGradient(x, y, 0, x, y, r);
    rg.addColorStop(0, col);
    rg.addColorStop(1, "transparent");
    g.fillStyle = rg;
    g.fillRect(0, 0, W, H);
  }

  const font = (w: number, s: number) => `${w} ${s}px ui-sans-serif, system-ui, -apple-system, 'Segoe UI', sans-serif`;
  g.fillStyle = "#c9c2ff";
  g.font = font(700, 40);
  g.fillText("NeuroCut", 80, 110);
  g.fillStyle = "#a9a5c9";
  g.font = font(400, 28);
  g.fillText("Brain-response pre-test", 80, 152);

  g.fillStyle = "#f1efff";
  g.font = font(700, 54);
  g.fillText(v.label.slice(0, 28), 80, 260);

  // grade ring
  const gr = grade(v.summary.neuro_score);
  const cx = 250, cy = 470, R = 140;
  g.lineWidth = 22;
  g.strokeStyle = "rgba(255,255,255,0.08)";
  g.beginPath();
  g.arc(cx, cy, R, 0, Math.PI * 2);
  g.stroke();
  g.strokeStyle = gr.tone;
  g.lineCap = "round";
  g.beginPath();
  g.arc(cx, cy, R, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * Math.min(1, v.summary.neuro_score / 70));
  g.stroke();
  g.textAlign = "center";
  g.fillStyle = gr.tone;
  g.font = font(800, 130);
  g.fillText(gr.letter, cx, cy + 45);
  g.fillStyle = "#a9a5c9";
  g.font = font(500, 28);
  g.fillText(`NeuroScore ${v.summary.neuro_score}`, cx, cy + R + 70);
  g.textAlign = "left";

  const p = persona(v);
  g.font = font(400, 72);
  g.fillText(p.emoji, 470, 430);
  g.fillStyle = "#f1efff";
  g.font = font(700, 46);
  g.fillText(p.name, 470, 500);
  g.fillStyle = "#a9a5c9";
  g.font = font(400, 26);
  wrap(g, p.blurb, 470, 545, 540, 34);
  g.fillStyle = "#f1efff";
  g.font = font(600, 30);
  g.fillText(`Hook (first 6 s): ${v.summary.hook_score}`, 470, 650);

  // metric bars
  let y = 790;
  METRICS.forEach((m, i) => {
    const val = v.summary[m];
    g.fillStyle = "#d9d5f5";
    g.font = font(500, 28);
    g.fillText(METRIC_LABELS[m], 80, y);
    g.textAlign = "right";
    g.fillText(String(Math.round(val)), W - 80, y);
    g.textAlign = "left";
    g.fillStyle = "rgba(255,255,255,0.08)";
    roundRect(g, 80, y + 16, W - 160, 16, 8);
    g.fillStyle = SLOT[i];
    roundRect(g, 80, y + 16, ((W - 160) * Math.max(0, Math.min(100, val))) / 100, 16, 8);
    y += 82;
  });

  const earned = badges(v).filter((b) => b.earned);
  g.font = font(500, 30);
  g.fillStyle = "#f1efff";
  g.fillText(earned.length ? earned.map((b) => `${b.emoji} ${b.name}`).join("   ") : "No badges yet. Next cut!", 80, y + 30);

  g.fillStyle = "#8d88b5";
  g.font = font(400, 22);
  g.fillText(
    `${engine.is_neural ? "Neural engine" : "Feature-based engine (not neural)"} · predicted average response, not real viewers`,
    80,
    H - 70,
  );

  return new Promise((res, rej) => c.toBlob((b) => (b ? res(b) : rej(new Error("Could not render image"))), "image/png"));
}

function roundRect(g: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  g.beginPath();
  g.roundRect(x, y, Math.max(w, 0.1), h, r);
  g.fill();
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
