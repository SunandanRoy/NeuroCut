"use client";
import { useEffect, useRef } from "react";
import type { ViewBox } from "@/lib/types";

const FULL: ViewBox = { x0: 0, y0: 0, x1: 1, y1: 1 };

/** Where in the frame the image model found evidence for its top label.
 *  `focus` is an 8x8 hex map (0-f) over the model's view; drawn as a soft glow.
 *  `aspect` is the video's natural width/height, so the overlay sits on the
 *  picture itself, not on the letterbox bars. */
export default function FocusOverlay({ focus, view, aspect }: { focus: string; view?: ViewBox | null; aspect: number }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const n = Math.round(Math.sqrt(focus.length)) || 8;

  useEffect(() => {
    const c = ref.current;
    const ctx = c?.getContext("2d");
    if (!c || !ctx) return;
    // Spotlight: dim where there is no evidence, faint warm tint at the peak.
    const img = ctx.createImageData(n, n);
    for (let i = 0; i < n * n; i++) {
      const v = parseInt(focus[i] ?? "0", 16) / 15;
      const dim = (1 - v) * 0.62;
      const tint = v * v * 0.18;
      const a = dim + tint;
      const k = a > 0 ? tint / a : 0; // blend black -> warm by how much is tint
      img.data.set([Math.round(255 * k), Math.round(200 * k), Math.round(110 * k), Math.round(255 * a)], i * 4);
    }
    ctx.putImageData(img, 0, 0);
  }, [focus, n]);

  // Picture rectangle inside the 16:9 player box (object-fit: contain).
  const box = 16 / 9;
  const w = aspect >= box ? 1 : aspect / box;
  const h = aspect >= box ? box / aspect : 1;
  const v = view ?? FULL;
  const cropped = v.x0 > 0.001 || v.y0 > 0.001;

  return (
    <div
      className="pointer-events-none absolute"
      style={{ left: `${((1 - w) / 2) * 100}%`, top: `${((1 - h) / 2) * 100}%`, width: `${w * 100}%`, height: `${h * 100}%` }}
      aria-hidden
    >
      <div
        className={`absolute rounded-sm ${cropped ? "border border-dashed border-white/25" : ""}`}
        style={{ left: `${v.x0 * 100}%`, top: `${v.y0 * 100}%`, width: `${(v.x1 - v.x0) * 100}%`, height: `${(v.y1 - v.y0) * 100}%` }}
      >
        <canvas
          ref={ref}
          width={n}
          height={n}
          className="absolute inset-0 h-full w-full"
          style={{ filter: "blur(18px)" }}
        />
        {cropped && (
          <span className="absolute bottom-1 left-1 rounded bg-black/60 px-1 text-[10px] text-white/70">Model&apos;s view</span>
        )}
      </div>
    </div>
  );
}
