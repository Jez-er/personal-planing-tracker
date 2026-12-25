import { formatDay, formatDayShort, formatMonth, formatWeekday } from "../format.ts";
import type { Range } from "../metrics/model.ts";
import { addDays, dayBounds, monthStart, weekStart } from "./kyiv.ts";

export type PeriodKind = "day" | "week" | "month" | "year" | "custom";

export interface Period {
  kind: PeriodKind;
  range: Range;
  /** Попередній такий самий період. */
  previous: Range;
  label: string;
  /** Параметри адреси для цього, попереднього й наступного періодів. */
  query: string;
  previousQuery: string;
  nextQuery: string;
}

type Params = Record<string, string | string[] | undefined>;

const MAX_CUSTOM_DAYS = 731;

export function isDay(value: unknown): value is string {
  return typeof value === "string" && /^20\d\d-\d\d-\d\d$/.test(value) && !Number.isNaN(Date.parse(value)) && addDays(value, 0) === value;
}

/** Розбирає період з адреси. Некоректні значення дають типовий період, а не помилку. */
export function parsePeriod(params: Params, today: string, fallback: PeriodKind = "week"): Period {
  if (params.p === "custom" && isDay(params.from) && isDay(params.to) && params.from <= params.to) {
    const length = Math.min(MAX_CUSTOM_DAYS, days(params.from, params.to) + 1);
    const range = { from: params.from, to: addDays(params.from, length) };
    const at = (shift: number) => `p=custom&from=${addDays(range.from, shift)}&to=${addDays(range.to, shift - 1)}`;
    return {
      kind: "custom", range, previous: { from: addDays(range.from, -length), to: range.from },
      label: `${formatDay(range.from)} – ${formatDay(addDays(range.to, -1))}`,
      query: at(0), previousQuery: at(-length), nextQuery: at(length),
    };
  }
  const kinds = ["day", "week", "month", "year"] as const;
  const kind = kinds.find((k) => k === params.p) ?? (fallback === "custom" ? "week" : fallback);
  const from = startOf(kind, isDay(params.d) ? params.d : today);
  const to = shift(kind, from, 1);
  const before = shift(kind, from, -1);
  return {
    kind, range: { from, to }, previous: { from: before, to: from }, label: label(kind, from, to),
    query: `p=${kind}&d=${from}`, previousQuery: `p=${kind}&d=${before}`, nextQuery: `p=${kind}&d=${to}`,
  };
}

/**
 * Момент, на який рахувати попередній період. Якщо поточний ще триває,
 * порівнюємо з тією ж кількістю часу від початку, а не з повним періодом.
 */
export function previousNow(period: Period, now: number): number {
  const start = dayBounds(period.range.from).start.getTime();
  const end = dayBounds(period.range.to).start.getTime();
  const previousEnd = dayBounds(period.previous.to).start.getTime();
  if (now < start || now >= end) return previousEnd;
  return Math.min(previousEnd, dayBounds(period.previous.from).start.getTime() + (now - start));
}

const days = (from: string, to: string) => Math.round((Date.parse(to) - Date.parse(from)) / 86_400_000);

function startOf(kind: Exclude<PeriodKind, "custom">, day: string): string {
  if (kind === "week") return weekStart(day);
  if (kind === "month") return monthStart(day);
  return kind === "year" ? `${day.slice(0, 4)}-01-01` : day;
}

function shift(kind: Exclude<PeriodKind, "custom">, from: string, by: 1 | -1): string {
  if (kind === "day") return addDays(from, by);
  if (kind === "week") return addDays(from, by * 7);
  if (kind === "month") return monthStart(addDays(from, by === 1 ? 31 : -1));
  return `${Number(from.slice(0, 4)) + by}-01-01`;
}

function label(kind: Exclude<PeriodKind, "custom">, from: string, to: string): string {
  if (kind === "day") return `${formatWeekday(from)}, ${formatDay(from)}`;
  if (kind === "week") return `${formatDayShort(from)} – ${formatDay(addDays(to, -1))}`;
  return kind === "month" ? formatMonth(from) : `${from.slice(0, 4)} рік`;
}
