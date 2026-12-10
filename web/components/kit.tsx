"use client";
import { Circle, Diamond, TriangleAlert } from "lucide-react";
import type { FlaggedEvent } from "@/lib/types";

export const SEVERITY = {
  high: { label: "High", color: "var(--status-high)", Icon: TriangleAlert },
  medium: { label: "Medium", color: "var(--status-medium)", Icon: Diamond },
  low: { label: "Low", color: "var(--status-low)", Icon: Circle },
} as const;

/** Status always carries icon + label, never colour alone. */
export function SeverityBadge({ severity }: { severity: FlaggedEvent["severity"] }) {
  const s = SEVERITY[severity];
  return (
    <span className="tag" style={{ color: s.color, borderColor: `color-mix(in oklab, ${s.color} 35%, transparent)` }}>
      <s.Icon size={12} strokeWidth={2.2} />
      {s.label}
    </span>
  );
}

export function PanelHeader({
  eyebrow,
  title,
  sub,
  right,
}: {
  eyebrow?: string;
  title: React.ReactNode;
  sub?: React.ReactNode;
  right?: React.ReactNode;
}) {
  return (
    <div className="flex flex-wrap items-start justify-between gap-3 border-b border-[var(--border)] px-4 py-3">
      <div className="min-w-0">
        {eyebrow && <div className="eyebrow">{eyebrow}</div>}
        <h3 className="text-[15px] font-semibold tracking-tight">{title}</h3>
        {sub && <p className="mt-0.5 text-[13px] muted">{sub}</p>}
      </div>
      {right && <div className="flex shrink-0 flex-wrap items-center gap-2">{right}</div>}
    </div>
  );
}

export function Sparkline({
  values,
  color,
  width = 120,
  height = 28,
  baseline = 50,
}: {
  values: number[];
  color: string;
  width?: number;
  height?: number;
  baseline?: number;
}) {
  if (values.length < 2) return null;
  const x = (i: number) => (i / (values.length - 1)) * width;
  const y = (v: number) => height - (Math.max(0, Math.min(100, v)) / 100) * height;
  const d = values.map((v, i) => `${i ? "L" : "M"}${x(i).toFixed(1)},${y(v).toFixed(1)}`).join("");
  return (
    <svg width={width} height={height} className="overflow-visible" aria-hidden>
      <line x1={0} x2={width} y1={y(baseline)} y2={y(baseline)} stroke="var(--border-strong)" strokeDasharray="2 3" />
      <path d={`${d}L${width},${height}L0,${height}Z`} fill={color} opacity={0.08} />
      <path d={d} fill="none" stroke={color} strokeWidth={1.5} strokeLinejoin="round" />
    </svg>
  );
}

export function Seg<T extends string>({
  value,
  options,
  onChange,
  label,
}: {
  value: T;
  options: { id: T; label: React.ReactNode; title?: string }[];
  onChange: (v: T) => void;
  label?: string;
}) {
  return (
    <div className="seg" role="group" aria-label={label}>
      {options.map((o) => (
        <button key={o.id} aria-pressed={value === o.id} title={o.title} onClick={() => onChange(o.id)}>
          {o.label}
        </button>
      ))}
    </div>
  );
}

/** Level bar on the diverging scale used by the 3D brain (50 = typical). */
export function LevelBar({ value }: { value: number }) {
  const v = Math.max(0, Math.min(100, value));
  const above = v >= 50;
  const w = Math.abs(v - 50);
  return (
    <div className="relative h-1.5 w-full rounded-full bg-[var(--panel-3)]">
      <div className="absolute inset-y-0 left-1/2 w-px bg-[var(--border-strong)]" />
      <div
        className="absolute inset-y-0 rounded-full transition-all duration-300"
        style={{
          left: above ? "50%" : `${50 - w}%`,
          width: `${w}%`,
          background: above ? "linear-gradient(90deg,#c0302a,#ff8a1a)" : "linear-gradient(90deg,#7fd4ff,#2f7fe0)",
        }}
      />
    </div>
  );
}
