"use client";

import { useRouter } from "next/navigation";
import { Bar, BarChart, CartesianGrid, Legend, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { formatDecimal } from "../../src/format.ts";

export interface Series {
  key: string;
  name: string;
  color: string;
}

export interface ChartRow {
  label: string;
  /** Повний підпис для підказки. */
  title: string;
  href?: string;
  values: Record<string, number>;
  /** Готові підписи значень для підказки. */
  texts?: Record<string, string>;
}

interface Props {
  rows: ChartRow[];
  series: Series[];
  label: string;
  unit?: string;
  stacked?: boolean;
  horizontal?: boolean;
  limit?: { value: number; name: string };
  percent?: boolean;
}

const axis = { stroke: "var(--line)", tick: { fill: "var(--muted)", fontSize: 12 }, tickLine: false };

/** Стовпчики від нуля. Натискання відкриває задачі цього стовпчика. */
export function Bars({ rows, series, label, unit = "", stacked, horizontal, limit, percent }: Props) {
  const router = useRouter();
  const data = rows.map((r) => ({ ...r.values, label: r.label, row: r }));
  const tick = (v: number) => (percent ? `${Math.round(v * 100)} %` : formatDecimal(v));
  const value = percent
    ? { type: "number" as const, domain: [0, 1] as [number, number], ticks: [0, 0.25, 0.5, 0.75, 1] }
    : { type: "number" as const, domain: [0, "auto"] as [number, "auto"], allowDecimals: false };
  const height = horizontal ? rows.length * 30 + 70 : 260;

  return (
    <div role="img" aria-label={label} className="text-sm">
      <ResponsiveContainer width="100%" height={height}>
        <BarChart
          data={data} layout={horizontal ? "vertical" : "horizontal"} barGap={2} margin={{ top: 20, right: 12, bottom: 0, left: 0 }}
          onClick={(state) => {
            const href = rows[Number(state.activeTooltipIndex)]?.href;
            if (href) router.push(href);
          }}
          style={{ cursor: rows.some((r) => r.href) ? "pointer" : "default" }}
        >
          <CartesianGrid stroke="var(--line)" horizontal={!horizontal} vertical={Boolean(horizontal)} />
          {horizontal
            ? <><XAxis {...axis} {...value} tickFormatter={tick} axisLine={false} /><YAxis {...axis} type="category" dataKey="label" width={92} interval={0} /></>
            : <><XAxis {...axis} dataKey="label" minTickGap={8} /><YAxis {...axis} {...value} tickFormatter={tick} axisLine={false} width={40} /></>}
          <Tooltip
            cursor={{ fill: "var(--h0)" }} isAnimationActive={false}
            content={({ active, payload }) => {
              const row = payload?.[0]?.payload?.row as ChartRow | undefined;
              if (!active || !row) return null;
              return (
                <div className="border-line bg-card text-ink rounded-md border px-3 py-2 shadow-lg">
                  <p className="font-medium">{row.title}</p>
                  {series.filter((s) => row.values[s.key]).map((s) => (
                    <p key={s.key} className="flex items-center gap-2">
                      <span className="size-2.5 rounded-sm" style={{ background: s.color }} />{s.name}
                      <span className="ml-auto pl-4 tabular-nums">{row.texts?.[s.key] ?? `${tick(row.values[s.key]!)}${unit}`}</span>
                    </p>
                  ))}
                </div>
              );
            }}
          />
          {series.length > 1 && (
            <Legend verticalAlign="bottom" content={() => (
              <ul className="text-muted flex flex-wrap gap-x-4 gap-y-1 pt-2">
                {series.map((s) => <li key={s.key} className="flex items-center gap-1.5"><span className="size-2.5 rounded-sm" style={{ background: s.color }} />{s.name}</li>)}
              </ul>
            )} />
          )}
          {series.map((s) => (
            <Bar
              key={s.key} dataKey={s.key} name={s.name} fill={s.color} maxBarSize={horizontal ? 18 : 22} isAnimationActive={false}
              {...(stacked ? { stackId: "all", stroke: "var(--page)", strokeWidth: 2 } : { radius: horizontal ? [0, 4, 4, 0] as const : [4, 4, 0, 0] as const })}
            />
          ))}
          {limit && (
            <ReferenceLine
              {...(horizontal ? { x: limit.value } : { y: limit.value })} stroke="var(--muted)" strokeWidth={1.5} strokeDasharray="6 4" ifOverflow="extendDomain"
              label={{ value: limit.name, position: "insideTopRight", dy: -22, fill: "var(--muted)", fontSize: 12 }}
            />
          )}
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}
