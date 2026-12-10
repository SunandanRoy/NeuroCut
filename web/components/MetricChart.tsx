"use client";
import {
  CartesianGrid,
  Legend,
  Line,
  LineChart,
  ReferenceArea,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import type { FlaggedEvent } from "@/lib/types";

export interface Series {
  key: string;
  label: string;
  color: string;
  values: number[];
  dashed?: boolean;
}

export const fmtTime = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, "0")}`;

const SEV_FILL: Record<FlaggedEvent["severity"], string> = { high: "#eb6263", medium: "#d28e05", low: "#9c9c9c" };

export default function MetricChart({
  times,
  series,
  currentTime,
  events = [],
  onSeek,
  height = 280,
}: {
  times: number[];
  series: Series[];
  currentTime?: number;
  events?: FlaggedEvent[];
  onSeek?: (t: number) => void;
  height?: number;
}) {
  const data = times.map((t, i) => {
    const row: Record<string, number> = { t };
    for (const s of series) row[s.key] = s.values[i];
    return row;
  });
  return (
    <div style={{ height }} className="w-full select-none">
      <ResponsiveContainer>
        <LineChart
          data={data}
          margin={{ top: 8, right: 16, bottom: 4, left: -16 }}
          onClick={(st) => {
            const label = (st as { activeLabel?: number | string } | null)?.activeLabel;
            if (label != null && onSeek) onSeek(Number(label));
          }}
          style={{ cursor: onSeek ? "pointer" : "default" }}
        >
          <CartesianGrid stroke="rgba(160,150,255,0.1)" vertical={false} />
          <XAxis
            dataKey="t"
            type="number"
            domain={[0, times[times.length - 1] ?? 0]}
            tickFormatter={fmtTime}
            stroke="#a9a5c9"
            tick={{ fontSize: 11 }}
            tickLine={false}
          />
          <YAxis domain={[0, 100]} ticks={[0, 25, 50, 75, 100]} stroke="#a9a5c9" tick={{ fontSize: 11 }} tickLine={false} axisLine={false} />
          {events.map((e) => (
            <ReferenceArea key={e.id} x1={e.start_s} x2={e.end_s} fill={SEV_FILL[e.severity]} fillOpacity={0.12} ifOverflow="hidden" />
          ))}
          <Tooltip
            contentStyle={{ background: "rgba(16,14,34,0.92)", border: "1px solid rgba(160,150,255,0.25)", borderRadius: 10, fontSize: 12 }}
            labelStyle={{ color: "#efefef" }}
            itemStyle={{ color: "#efefef" }}
            labelFormatter={(t) => fmtTime(Number(t))}
            formatter={(v, name) => [Number(v).toFixed(0), name]}
            itemSorter={(item) => series.findIndex((s) => s.key === item.dataKey)}
          />
          <Legend
            wrapperStyle={{ fontSize: 12, color: "#9c9c9c" }}
            iconType="plainline"
            itemSorter={(item) => series.findIndex((s) => s.key === item.dataKey)}
          />
          {series.map((s) => (
            <Line
              key={s.key}
              dataKey={s.key}
              name={s.label}
              stroke={s.color}
              strokeWidth={2}
              strokeDasharray={s.dashed ? "5 4" : undefined}
              dot={false}
              activeDot={{ r: 4, stroke: "#0b0918", strokeWidth: 2 }}
              isAnimationActive={false}
            />
          ))}
          {currentTime != null && <ReferenceLine x={currentTime} stroke="#efefef" strokeWidth={1.5} />}
        </LineChart>
      </ResponsiveContainer>
    </div>
  );
}
