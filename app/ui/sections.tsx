import type { ReactNode } from "react";
import { formatDay, formatDayShort, formatDuration, formatMonth, formatNumber, formatPercent } from "../../src/format.ts";
import type { GoalResult, GoalType } from "../../src/metrics/goals.ts";
import { groupTime, minutesByDay, trust, type Entry } from "../../src/metrics/facts.ts";
import type { Dataset, Range } from "../../src/metrics/model.ts";
import type { Filter, SetName } from "../../src/metrics/sets.ts";
import { addDays, monthStart, weekStart } from "../../src/time/kyiv.ts";
import type { Period } from "../../src/time/period.ts";
import { rowsHref } from "../context.ts";
import type { ChartRow } from "./charts.tsx";
import { Delta, Num, PlanFactBars, sphereColor } from "./kit.tsx";

/** Звідки взявся факт. Стоїть біля кожного графіка з фактом. */
export function Trust({ facts, period, filter }: { facts: Entry[]; period: Period; filter?: Filter }) {
  if (facts.length === 0) return <>Фактичного часу ще немає.</>;
  const share = trust(facts);
  const names: Array<[keyof typeof share & SetName, string]> = [["confirmed", "підтверджено"], ["measured", "виміряно"], ["assumed", "припущення"]];
  const known = names.filter(([key]) => share[key] > 0);
  return <>Факт: {known.map(([key, name], i) => <span key={key}>{i > 0 && ", "}{name} <Num href={rowsHref(key, period, filter)}>{formatPercent(share[key])}</Num></span>)}.</>;
}

export function SphereTime({ ds, period, plan, facts, previous }: { ds: Dataset; period: Period; plan: Entry[]; facts: Entry[]; previous: Entry[] }) {
  const rows = groupTime(ds, "sphere", plan, facts, previous).filter((r) => r.plan > 0 || r.fact > 0);
  return (
    <PlanFactBars rows={rows.map((r) => ({
      key: r.key, label: r.name, color: sphereColor(ds.spheres.get(Number(r.key))), plan: r.plan, fact: r.fact,
      planText: formatDuration(r.plan), factText: formatDuration(r.fact),
      planHref: rowsHref("plan", period, { sphere: r.key }), factHref: rowsHref("fact", period, { sphere: r.key }),
      note: <Delta minutes={r.fact - r.previousFact} />,
    }))} />
  );
}

/** Стовпчики тренду: дні, для довших періодів тижні або місяці. */
export function trendRows(range: Range, plan: Entry[], facts: Entry[]): ChartRow[] {
  const length = (Date.parse(range.to) - Date.parse(range.from)) / 86_400_000;
  const unit = length <= 31 ? "day" : length <= 130 ? "week" : "month";
  const start = (day: string) => (unit === "day" ? day : unit === "week" ? weekStart(day) : monthStart(day));
  const next = (day: string) => (unit === "day" ? addDays(day, 1) : unit === "week" ? addDays(day, 7) : monthStart(addDays(day, 31)));
  const [planByDay, factByDay] = [minutesByDay(plan), minutesByDay(facts)];
  const total = (map: Map<string, number>, from: string, to: string) => [...map].reduce((a, [day, m]) => (day >= from && day < to ? a + m : a), 0);

  const rows: ChartRow[] = [];
  for (let from = start(range.from); from < range.to; from = next(from)) {
    const [p, f] = [total(planByDay, from, next(from)), total(factByDay, from, next(from))];
    rows.push({
      label: unit === "month" ? formatMonth(from).split(" ")[0]! : formatDayShort(from),
      title: unit === "day" ? formatDay(from) : unit === "week" ? `Тиждень від ${formatDayShort(from)}` : formatMonth(from),
      href: unit === "day" ? `/day?d=${from}` : `/?p=${unit}&d=${from}`,
      values: { fact: f / 60, plan: p / 60 }, texts: { fact: formatDuration(f), plan: formatDuration(p) },
    });
  }
  return rows;
}

export const PLAN_FACT = [{ key: "fact", name: "Факт", color: "var(--accent)" }, { key: "plan", name: "План", color: "var(--track)" }];

const isHours = (type: GoalType) => type === "min_hours" || type === "max_hours";

export function goalAmount(type: GoalType, value: number): string {
  if (isHours(type)) return formatDuration(value * 60);
  return type === "completion_rate" ? `${formatNumber(value)} %` : formatNumber(value);
}

/** «4 год з 6 год, ще 1 год у плані, бракує 1 год». */
export function goalText({ version: v, done, planned, missing, finished }: GoalResult): string {
  const amount = (n: number) => goalAmount(v.type, n);
  if (v.type === "completion_rate") return `${amount(done)} за цілі від ${amount(v.target)}`;
  const parts = [v.type === "max_hours" ? `${amount(done)} за межі ${amount(v.target)}` : `${amount(done)} з ${amount(v.target)}`];
  if (!finished && planned > 0) parts.push(`ще ${amount(planned)} у плані`);
  if (missing > 0) parts.push(`бракує ${amount(missing)}`);
  return parts.join(", ");
}

export const metText = (r: GoalResult): string => (r.met === null ? (r.finished ? "немає даних" : "триває") : r.met ? "виконано" : "не виконано");

export const Dl = ({ items }: { items: Array<[ReactNode, ReactNode]> }) => (
  <dl className="grid grid-cols-[1fr_auto] gap-x-6 gap-y-2">
    {items.map(([name, value], i) => <div key={i} className="contents"><dt className="text-muted">{name}</dt><dd className="text-right font-medium tabular-nums">{value}</dd></div>)}
  </dl>
);
