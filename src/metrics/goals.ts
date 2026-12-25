import { addDays, dayBounds, kyivDay, monthStart, weekStart } from "../time/kyiv.ts";
import { planOf } from "./blocks.ts";
import { factsOf, planEntries, totalMinutes, type Entry } from "./facts.ts";
import { countedTasks, type Dataset, type Range, type Task } from "./model.ts";
import { completionOf, isOverdue, scheduledDay } from "./planning.ts";

export type GoalType = "min_hours" | "max_hours" | "completed_count" | "completion_rate";
export type GoalScope = "all" | "sphere" | "list" | "tag";
export type GoalPeriod = "week" | "month";

/** Умови цілі, чинні з початку певного періоду. Зміна цілі додає нову версію, а не переписує стару. */
export interface GoalVersion {
  effectiveFrom: string;
  type: GoalType;
  /** Години, кількість або відсотки залежно від типу. */
  target: number;
  scope: GoalScope;
  scopeValue: string | null;
}

export interface Goal {
  id: number;
  name: string;
  period: GoalPeriod;
  archivedOn: string | null;
  versions: GoalVersion[];
}

export interface GoalResult {
  range: Range;
  version: GoalVersion;
  /** У тих самих одиницях, що й target. */
  done: number;
  planned: number;
  missing: number;
  finished: boolean;
  /** null: період триває або даних для висновку немає. */
  met: boolean | null;
}

export const periodStart = (period: GoalPeriod, day: string) => (period === "week" ? weekStart(day) : monthStart(day));
export const nextPeriod = (period: GoalPeriod, start: string) => (period === "week" ? addDays(start, 7) : monthStart(addDays(start, 31)));

export const versionFor = (goal: Goal, start: string): GoalVersion | undefined =>
  goal.versions.filter((v) => v.effectiveFrom <= start).sort((a, b) => (a.effectiveFrom < b.effectiveFrom ? 1 : -1))[0];

export function evaluateGoal(ds: Dataset, goal: Goal, start: string, now: number): GoalResult | null {
  const version = versionFor(goal, start);
  if (!version) return null;
  const range = { from: start, to: nextPeriod(goal.period, start) };
  const finished = dayBounds(range.to).start.getTime() <= now;
  const { done, planned, records } = measure(ds, version, range, now);
  const reached = version.type === "max_hours" ? done <= version.target : done >= version.target;
  return {
    range, version, done, planned, finished,
    missing: version.type === "min_hours" || version.type === "completed_count" ? Math.max(0, version.target - done - planned) : 0,
    // Перевищений максимум уже не виправити, досягнутий мінімум уже не втратити.
    met: finished
      ? version.type === "completion_rate" && records === 0 ? null : reached
      : version.type === "max_hours" ? (reached ? null : false)
      : version.type === "completion_rate" ? null : reached || null,
  };
}

function measure(ds: Dataset, v: GoalVersion, range: Range, now: number): { done: number; planned: number; records: number } {
  if (v.type === "min_hours" || v.type === "max_hours") {
    const matches = (e: Entry) => inScope(v, e);
    const facts = factsOf(ds, range, now).filter(matches);
    const plan = planOf(ds, range);
    const ahead = planEntries({ ...plan, parts: plan.parts.filter((p) => p.end > now && p.task.status === 0) }).filter(matches);
    return { done: totalMinutes(facts) / 60, planned: totalMinutes(ahead) / 60, records: facts.length };
  }
  const tasks = countedTasks(ds).filter((t) => {
    const day = scheduledDay(t) ?? (t.completed === null ? null : kyivDay(new Date(t.completed)));
    return day !== null && day >= range.from && day < range.to && inScope(v, t);
  });
  if (v.type === "completed_count") {
    const open = (t: Task) => t.status === 0 && !isOverdue(t, now);
    return { done: tasks.filter((t) => t.status === 2).length, planned: tasks.filter(open).length, records: tasks.length };
  }
  const { byCount } = completionOf(tasks, now);
  return { done: byCount.of ? (byCount.part / byCount.of) * 100 : 0, planned: 0, records: byCount.of };
}

export function inScope(v: Pick<GoalVersion, "scope" | "scopeValue">, row: Pick<Entry, "sphereId" | "projectId" | "tags">): boolean {
  if (v.scope === "all") return true;
  if (v.scope === "sphere") return String(row.sphereId) === v.scopeValue;
  if (v.scope === "list") return row.projectId === v.scopeValue;
  return row.tags.includes(v.scopeValue ?? "");
}

/** Усі періоди від початку дії цілі до поточного, новіші спереду. */
export function goalHistory(ds: Dataset, goal: Goal, now: number, limit = 26): GoalResult[] {
  const first = goal.versions.map((v) => v.effectiveFrom).sort()[0];
  if (!first) return [];
  const last = goal.archivedOn ?? kyivDay(new Date(now));
  const results: GoalResult[] = [];
  for (let start = periodStart(goal.period, last); start >= first && results.length < limit; start = periodStart(goal.period, addDays(start, -1))) {
    const result = evaluateGoal(ds, goal, start, now);
    if (result) results.push(result);
  }
  return results;
}

/** Скільки завершених періодів поспіль виконано. Поточний не враховується. */
export function goalStreak(history: GoalResult[]): number {
  const finished = history.filter((r) => r.finished);
  const broken = finished.findIndex((r) => r.met !== true);
  return broken === -1 ? finished.length : broken;
}
