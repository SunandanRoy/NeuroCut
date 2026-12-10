"use client";
import { useEffect, useRef, useState } from "react";

/** Animated number that counts up to `value`. */
export function CountUp({ value, decimals = 0, ms = 900 }: { value: number; decimals?: number; ms?: number }) {
  const [shown, setShown] = useState(0);
  const from = useRef(0);
  useEffect(() => {
    const start = performance.now();
    const a = from.current;
    let raf = 0;
    const step = (now: number) => {
      const p = Math.min(1, (now - start) / ms);
      const eased = 1 - Math.pow(1 - p, 3);
      setShown(a + (value - a) * eased);
      if (p < 1) raf = requestAnimationFrame(step);
      else from.current = value;
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [value, ms]);
  return <>{shown.toFixed(decimals)}</>;
}

/** Circular gauge, 0-100. */
export function ScoreRing({
  value,
  size = 132,
  stroke = 10,
  color = "var(--accent)",
  children,
}: {
  value: number;
  size?: number;
  stroke?: number;
  color?: string;
  children?: React.ReactNode;
}) {
  const r = (size - stroke) / 2;
  const c = 2 * Math.PI * r;
  const p = Math.max(0, Math.min(100, value)) / 100;
  return (
    <div className="relative" style={{ width: size, height: size }}>
      <svg width={size} height={size} className="-rotate-90">
        <circle cx={size / 2} cy={size / 2} r={r} stroke="rgba(255,255,255,0.08)" strokeWidth={stroke} fill="none" />
        <circle
          cx={size / 2}
          cy={size / 2}
          r={r}
          stroke={color}
          strokeWidth={stroke}
          fill="none"
          strokeLinecap="round"
          strokeDasharray={c}
          strokeDashoffset={c * (1 - p)}
          style={{ transition: "stroke-dashoffset 1s cubic-bezier(.2,.8,.2,1)", filter: `drop-shadow(0 0 6px ${color})` }}
        />
      </svg>
      <div className="absolute inset-0 flex flex-col items-center justify-center text-center">{children}</div>
    </div>
  );
}

const CONFETTI_COLORS = ["#9b8cff", "#4fd1ff", "#ff8fd0", "#f5c84b", "#3fd99a"];

/** Short confetti burst; renders nothing after ~3 s. Respects reduced motion via CSS. */
export function Confetti({ fire }: { fire: number }) {
  const [pieces, setPieces] = useState<{ id: number; left: number; dx: number; rot: number; dur: number; color: string; delay: number }[]>([]);
  useEffect(() => {
    if (!fire) return;
    setPieces(
      Array.from({ length: 90 }, (_, i) => ({
        id: fire * 1000 + i,
        left: Math.random() * 100,
        dx: (Math.random() - 0.5) * 240,
        rot: Math.random() * 900 - 450,
        dur: 1.8 + Math.random() * 1.6,
        delay: Math.random() * 0.4,
        color: CONFETTI_COLORS[i % CONFETTI_COLORS.length],
      })),
    );
    const t = setTimeout(() => setPieces([]), 3800);
    return () => clearTimeout(t);
  }, [fire]);
  return (
    <>
      {pieces.map((p) => (
        <span
          key={p.id}
          className="confetti-piece"
          style={
            {
              left: `${p.left}vw`,
              background: p.color,
              animationDuration: `${p.dur}s`,
              animationDelay: `${p.delay}s`,
              "--dx": `${p.dx}px`,
              "--rot": `${p.rot}deg`,
            } as React.CSSProperties
          }
        />
      ))}
    </>
  );
}

export function SectionTitle({ kicker, title, sub }: { kicker?: string; title: React.ReactNode; sub?: React.ReactNode }) {
  return (
    <div className="mb-3">
      {kicker && <div className="text-[11px] font-semibold uppercase tracking-[0.18em] text-[var(--accent-2)]">{kicker}</div>}
      <h3 className="text-lg font-semibold tracking-tight">{title}</h3>
      {sub && <p className="text-sm muted">{sub}</p>}
    </div>
  );
}

/** Horizontal meter with a 50-baseline tick. */
export function Meter({ value, color, baseline = true }: { value: number; color: string; baseline?: boolean }) {
  return (
    <div className="relative h-2 w-full overflow-hidden rounded-full bg-white/8">
      <div
        className="h-full rounded-full"
        style={{ width: `${Math.max(0, Math.min(100, value))}%`, background: color, transition: "width 0.5s ease", boxShadow: `0 0 10px ${color}` }}
      />
      {baseline && <div className="absolute inset-y-0 left-1/2 w-px bg-white/30" title="Baseline (50)" />}
    </div>
  );
}
