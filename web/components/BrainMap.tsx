"use client";
import { useEffect, useState } from "react";
import { BRAIN_SYSTEMS, systemColor, type SystemId } from "@/lib/brain";

// Stylised left-hemisphere side view (front of the head on the left).
// Each brain system is a set of glowing blobs placed at its rough location;
// brightness and size follow the system's predicted activity (0-100).
const REGIONS: Record<SystemId, { cx: number; cy: number; rx: number; ry: number }[]> = {
  Visual: [{ cx: 352, cy: 150, rx: 34, ry: 40 }],
  SomMot: [
    { cx: 222, cy: 80, rx: 18, ry: 40 },
    { cx: 205, cy: 135, rx: 16, ry: 26 },
    { cx: 222, cy: 182, rx: 30, ry: 13 },
  ],
  DorsAttn: [
    { cx: 282, cy: 78, rx: 30, ry: 22 },
    { cx: 160, cy: 70, rx: 18, ry: 16 },
  ],
  SalVentAttn: [{ cx: 172, cy: 150, rx: 26, ry: 17 }],
  Default: [
    { cx: 78, cy: 125, rx: 24, ry: 30 },
    { cx: 312, cy: 122, rx: 24, ry: 20 },
  ],
  Cont: [
    { cx: 118, cy: 92, rx: 26, ry: 20 },
    { cx: 258, cy: 118, rx: 18, ry: 14 },
  ],
  Limbic: [
    { cx: 100, cy: 178, rx: 30, ry: 13 },
    { cx: 158, cy: 200, rx: 22, ry: 13 },
  ],
};

const LINKS: [SystemId, SystemId][] = [
  ["Visual", "DorsAttn"],
  ["DorsAttn", "Cont"],
  ["SalVentAttn", "Limbic"],
  ["Default", "Cont"],
  ["SomMot", "SalVentAttn"],
  ["Visual", "SomMot"],
];

const OUTLINE =
  "M58,150 C50,92 104,40 188,36 C262,32 336,52 370,104 C396,142 390,186 360,202 C344,216 314,216 294,210 C272,230 232,236 202,223 C172,241 122,237 100,216 C70,206 60,182 58,150 Z";

export default function BrainMap({
  levels,
  selected,
  onSelect,
  idle = false,
  className = "",
}: {
  levels?: Partial<Record<SystemId, number>>;
  selected?: SystemId | null;
  onSelect?: (id: SystemId) => void;
  /** Idle mode: regions flicker randomly (landing page / loading). */
  idle?: boolean;
  className?: string;
}) {
  const [hover, setHover] = useState<SystemId | null>(null);
  const [idleLv, setIdleLv] = useState<Partial<Record<SystemId, number>>>({});

  useEffect(() => {
    if (!idle) return;
    const tick = () =>
      setIdleLv(Object.fromEntries(BRAIN_SYSTEMS.map((s) => [s.id, 25 + Math.random() * 70])) as Record<SystemId, number>);
    tick();
    const id = setInterval(tick, 900);
    return () => clearInterval(id);
  }, [idle]);

  const lv = idle ? idleLv : levels ?? {};
  const focus = hover ?? selected ?? null;
  const center = (id: SystemId) => REGIONS[id][0];
  const label = focus ? BRAIN_SYSTEMS.find((s) => s.id === focus) : null;

  return (
    <div className={`relative ${className}`}>
      <svg viewBox="0 0 420 290" className="w-full" role="img" aria-label="Brain activity map">
        <defs>
          {BRAIN_SYSTEMS.map((s) => (
            <radialGradient key={s.id} id={`g-${s.id}`}>
              <stop offset="0%" style={{ stopColor: systemColor(s.id), stopOpacity: 1 }} />
              <stop offset="55%" style={{ stopColor: systemColor(s.id), stopOpacity: 0.45 }} />
              <stop offset="100%" style={{ stopColor: systemColor(s.id), stopOpacity: 0 }} />
            </radialGradient>
          ))}
          <linearGradient id="brain-fill" x1="0" x2="1" y1="0" y2="1">
            <stop offset="0%" stopColor="#2a2350" />
            <stop offset="100%" stopColor="#14112a" />
          </linearGradient>
          <filter id="soft"><feGaussianBlur stdDeviation="4" /></filter>
          <clipPath id="brain-clip"><path d={OUTLINE} /></clipPath>
        </defs>

        {/* cerebellum + brainstem */}
        <ellipse cx="322" cy="226" rx="44" ry="25" fill="#1b1736" stroke="rgba(170,160,255,0.25)" />
        <path d="M282,214 C284,240 276,262 270,284 L250,284 C256,262 258,238 256,220 Z" fill="#1b1736" stroke="rgba(170,160,255,0.2)" />
        {[0, 1, 2, 3].map((i) => (
          <path key={i} d={`M${292 + i * 12},${206 + i} q14,18 0,40`} stroke="rgba(170,160,255,0.12)" fill="none" />
        ))}

        <path d={OUTLINE} fill="url(#brain-fill)" stroke="rgba(170,160,255,0.35)" strokeWidth="1.5" />

        <g clipPath="url(#brain-clip)">
          {/* folds */}
          {[
            "M226,38 C214,80 222,120 202,168",
            "M112,176 C160,150 220,158 290,146",
            "M96,70 C130,90 120,130 150,140",
            "M262,40 C270,70 300,90 340,92",
            "M300,160 C320,140 350,150 372,130",
            "M140,48 C150,70 180,80 186,110",
            "M70,120 C90,110 100,130 120,124",
            "M250,170 C270,190 300,186 320,200",
          ].map((d) => (
            <path key={d} d={d} stroke="rgba(170,160,255,0.16)" strokeWidth="2" fill="none" strokeLinecap="round" />
          ))}

          {/* travelling signals between systems */}
          {LINKS.map(([a, b]) => {
            const p = center(a), q = center(b);
            const on = ((lv[a] ?? 0) + (lv[b] ?? 0)) / 2 > 55;
            return (
              <path
                key={a + b}
                d={`M${p.cx},${p.cy} Q${(p.cx + q.cx) / 2},${Math.min(p.cy, q.cy) - 30} ${q.cx},${q.cy}`}
                stroke="rgba(200,190,255,0.55)"
                strokeWidth="1.2"
                fill="none"
                className={on ? "signal" : ""}
                opacity={on ? 0.8 : 0.12}
              />
            );
          })}

          {BRAIN_SYSTEMS.map((s) => {
            const v = Math.max(0, Math.min(100, lv[s.id] ?? 40));
            const k = 0.65 + (v / 100) * 0.6;
            const dim = focus && focus !== s.id ? 0.25 : 1;
            return (
              <g
                key={s.id}
                onMouseEnter={() => setHover(s.id)}
                onMouseLeave={() => setHover(null)}
                onClick={() => onSelect?.(s.id)}
                style={{ cursor: onSelect ? "pointer" : "default", transition: "opacity 0.3s" }}
                opacity={dim}
              >
                {REGIONS[s.id].map((r, i) => (
                  <ellipse
                    key={i}
                    cx={r.cx}
                    cy={r.cy}
                    rx={r.rx * k}
                    ry={r.ry * k}
                    fill={`url(#g-${s.id})`}
                    opacity={0.2 + (v / 100) * 0.8}
                    filter="url(#soft)"
                    style={{ transition: "rx 0.5s ease, ry 0.5s ease, opacity 0.5s ease" }}
                  />
                ))}
              </g>
            );
          })}
        </g>
        <text x="52" y="282" fontSize="10" fill="rgba(200,195,240,0.5)">◀ front</text>
        <text x="350" y="282" fontSize="10" fill="rgba(200,195,240,0.5)">back ▶</text>
      </svg>
      {label && (
        <div className="pointer-events-none absolute left-2 top-2 rounded-lg bg-black/60 px-2 py-1 text-xs backdrop-blur">
          <span className="mr-1">{label.emoji}</span>
          <b>{label.name}</b>
          {lv[label.id] != null && <span className="muted"> · {Math.round(lv[label.id]!)}</span>}
        </div>
      )}
    </div>
  );
}
