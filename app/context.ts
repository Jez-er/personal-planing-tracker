import { cache } from "react";
import { planOf } from "../src/metrics/blocks.ts";
import { factsOf, planEntries } from "../src/metrics/facts.ts";
import type { Filter, SetName } from "../src/metrics/sets.ts";
import { loadDataset } from "../src/queries/dataset.ts";
import { kyivDay } from "../src/time/kyiv.ts";
import { parsePeriod, previousNow, type Period, type PeriodKind } from "../src/time/period.ts";
import { getDb } from "./db.ts";

export type SearchParams = Promise<Record<string, string | string[] | undefined>>;

/** Один набір даних на запит сторінки. */
export const getDataset = cache(() => loadDataset(getDb()));
export const getNow = cache(() => Date.now());
export const getToday = () => kyivDay(new Date(getNow()));

export async function getPeriod(params: SearchParams, fallback?: PeriodKind) {
  const [ds, search] = await Promise.all([getDataset(), params]);
  const now = getNow();
  const period = parsePeriod(search, getToday(), fallback);
  const plan = planOf(ds, period.range);
  const beforeNow = previousNow(period, now);
  return {
    ds, now, search, period, plan,
    planRows: planEntries(plan),
    facts: factsOf(ds, period.range, now),
    beforeNow,
    previousFacts: factsOf(ds, period.previous, beforeNow),
    comparedTo: COMPARED[period.kind],
  };
}

const COMPARED: Record<PeriodKind, string> = {
  day: "до попереднього дня", week: "до минулого тижня", month: "до минулого місяця", year: "до минулого року", custom: "до попереднього періоду",
};

/** Адреса списку задач, з яких складається число. */
export function rowsHref(set: SetName, period: Pick<Period, "query">, filter: Filter = {}): string {
  const extra = Object.entries(filter).flatMap(([k, v]) => (v === undefined ? [] : [`&${k}=${encodeURIComponent(v)}`])).join("");
  return `/tasks?set=${set}&${period.query}${extra}`;
}
