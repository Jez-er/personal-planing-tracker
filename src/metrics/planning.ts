import { DateTime } from "luxon";
import { dayBounds, kyivDay, localTime, ZONE } from "../time/kyiv.ts";
import { blockMinutes, daysOf, isBlock, partMinutes, type Plan, type Segment } from "./blocks.ts";
import type { Entry } from "./facts.ts";
import {
  countedTasks, groupBy, median, MIN_RECORDS, ratio, reliableMedian, sum, toRef, type Dataset, type Range, type Ratio, type Ref, type Task,
} from "./model.ts";

/** День, на який поставлено задачу. */
export const scheduledDay = (t: Task): string | null =>
  t.isAllDay ? t.allDayDate : t.start === null ? null : kyivDay(new Date(t.start));

/** Момент, після якого невиконана задача прострочена. */
export function endMoment(t: Task): number | null {
  if (t.start === null) return null;
  if (!t.isAllDay) return Math.max(t.start, t.due ?? t.start);
  return Math.max(dayBounds(t.allDayDate!).end.getTime(), t.due ?? 0);
}

export const isOverdue = (t: Task, now: number) => t.status === 0 && (endMoment(t) ?? Infinity) <= now;

const scheduledIn = (ds: Dataset, range: Range) =>
  countedTasks(ds).filter((t) => {
    const day = scheduledDay(t);
    return day !== null && day >= range.from && day < range.to;
  });

// ── Виконання ────────────────────────────────────────────────────────────────

export interface Completion {
  done: Task[];
  cancelled: Task[];
  overdue: Task[];
  byCount: Ratio;
  byMinutes: Ratio;
  cancelledShare: Ratio;
}

/** Завершені ÷ (завершені + скасовані + прострочені). */
export function completionOf(tasks: Task[], now: number): Completion {
  const done = tasks.filter((t) => t.status === 2);
  const cancelled = tasks.filter((t) => t.status === -1);
  const overdue = tasks.filter((t) => isOverdue(t, now));
  const all = [...done, ...cancelled, ...overdue];
  const minutes = (rows: Task[]) => sum(rows.map(blockMinutes));
  return {
    done, cancelled, overdue,
    byCount: ratio(done.length, all.length),
    byMinutes: ratio(minutes(done), minutes(all), all.filter(isBlock).length),
    cancelledShare: ratio(cancelled.length, all.length),
  };
}

export const completion = (ds: Dataset, range: Range, now: number) => completionOf(scheduledIn(ds, range), now);

export const completionBySphere = (ds: Dataset, range: Range, now: number) =>
  [...groupBy(scheduledIn(ds, range), (t) => t.sphereId)].map(([sphereId, tasks]) => ({ sphereId, ...completionOf(tasks, now) }));

// ── Ранковий план ────────────────────────────────────────────────────────────

export type MorningOutcome = "done" | "moved" | "cancelled" | "overdue" | "pending";

export interface Morning {
  days: number;
  lateDays: number;
  items: Array<Ref & { day: string; outcome: MorningOutcome }>;
  added: Ref[];
  rate: Ratio;
}

/** Порівнює знімок плану з тим, що сталося. Дні без знімка не враховуються. */
export function morning(ds: Dataset, range: Range, now: number): Morning {
  const snapshots = ds.snapshots.filter((s) => s.day >= range.from && s.day < range.to);
  const counted = countedTasks(ds);
  const countedIds = new Set(counted.map((t) => t.id));
  // Повторювана задача після виконання отримує нову дату, а виконана копія — новий id.
  const slot = (title: string, projectId: string, start: number | null) => `${projectId}|${start}|${title}`;
  const doneSlots = new Set(counted.filter((t) => t.status === 2).map((t) => slot(t.title, t.projectId, t.start)));
  const byDay = groupBy(counted, scheduledDay);

  const items: Morning["items"] = [];
  const added: Ref[] = [];
  for (const { day, items: plan } of snapshots) {
    for (const item of plan) {
      const task = ds.byId.get(item.taskId);
      // Видалена задача лишається в знімку, а нотатки й «Не рахувати» — ні.
      if (task && !task.missing && !countedIds.has(task.id)) continue;
      items.push({ taskId: item.taskId, title: item.title, sphereId: task?.sphereId ?? null, day, outcome: outcome(item, task, day) });
    }
    const planned = new Set(plan.flatMap((i) => [i.taskId, slot(i.title, i.projectId, i.start)]));
    for (const t of byDay.get(day) ?? []) {
      if (!planned.has(t.id) && !planned.has(slot(t.title, t.projectId, t.start))) added.push(toRef(t, { day, minutes: blockMinutes(t) }));
    }
  }
  const settled = items.filter((i) => i.outcome !== "pending");
  return {
    days: snapshots.length,
    lateDays: snapshots.filter((s) => s.late).length,
    items, added,
    rate: ratio(settled.filter((i) => i.outcome === "done").length, settled.length),
  };

  function outcome(item: (typeof snapshots)[number]["items"][number], task: Task | undefined, day: string): MorningOutcome {
    if (doneSlots.has(slot(item.title, item.projectId, item.start))) return "done";
    if (!task || task.missing || task.status === -1) return "cancelled";
    // Блок через північ належить обом дням: порівнюємо з його власним днем.
    const plannedDay = item.start === null || item.isAllDay ? day : kyivDay(new Date(item.start));
    const sameDay = scheduledDay(task) === plannedDay || scheduledDay(task) === day;
    if (!sameDay) return "moved";
    if (task.status === 2) return "done";
    return isOverdue(task, now) ? "overdue" : "pending";
  }
}

// ── Точність оцінок ──────────────────────────────────────────────────────────

/** Факт ÷ план: лише підтверджені й виміряні блоки. */
export function estimateRatio(facts: Entry[]) {
  const known = facts.filter((e) => e.source !== "assumed" && e.planned !== null && e.planned > 0);
  const summarize = (rows: Entry[]) => ({ rows, median: reliableMedian(rows.map((e) => e.minutes / e.planned!)) });
  return {
    ...summarize(known),
    bySphere: [...groupBy(known, (e) => e.sphereId)].map(([sphereId, rows]) => ({ sphereId, ...summarize(rows) })),
  };
}

/** «~2 год», «30 хв», «1.5 год», «1 год 30 хв» → хвилини. Береться перша оцінка в тексті. */
export function parseEstimate(text: string | null): number | null {
  if (!text) return null;
  const number = String.raw`(\d+(?:[.,]\d+)?)`;
  const hours = String.raw`\s*(?:год(?:ин[аиу]?)?|г|h|hours?)(?![\p{L}\d])\.?`;
  const minutes = String.raw`\s*(?:хв(?:илин[аиу]?)?|min|m)(?![\p{L}\d])`;
  const match = new RegExp(`(?<![\\d.,:])(?:${number}${hours}(?:\\s*${number}${minutes})?|${number}${minutes})`, "iu").exec(text);
  if (!match) return null;
  const value = (s: string | undefined) => (s ? Number(s.replace(",", ".")) : 0);
  const total = Math.round(value(match[1]) * 60 + value(match[2]) + value(match[3]));
  return total > 0 ? total : null;
}

export function textEstimates(ds: Dataset, range: Range) {
  const rows = scheduledIn(ds, range).filter(isBlock).flatMap((task) => {
    const estimate = parseEstimate(task.content);
    return estimate ? [{ task, estimate, block: blockMinutes(task) }] : [];
  });
  return { rows, median: reliableMedian(rows.map((r) => r.block / r.estimate)) };
}

// ── Перенесення ──────────────────────────────────────────────────────────────

/** Перенесення — зміна дня. Повторювані задачі не враховуються: там зміна дати може бути наступним повторенням. */
export function moves(ds: Dataset, range: Range) {
  const counted = new Set(countedTasks(ds).map((t) => t.id));
  const list = ds.moves.filter((m) => {
    if (m.recurring || m.from === null || m.to === null || !counted.has(m.taskId)) return false;
    const noticed = kyivDay(new Date(m.noticedAt));
    return noticed >= range.from && noticed < range.to && kyivDay(new Date(m.from)) !== kyivDay(new Date(m.to));
  });
  const byTask = [...groupBy(list, (m) => m.taskId)]
    .map(([id, rows]) => ({ task: ds.byId.get(id)!, count: rows.length }))
    .sort((a, b) => b.count - a.count || a.task.title.localeCompare(b.task.title, "uk"));
  return { total: list.length, byTask };
}

/** Скільки днів між створенням задачі та її блоком. */
export function horizon(ds: Dataset, range: Range) {
  const rows = scheduledIn(ds, range).filter(isBlock).flatMap((task) => {
    if (task.created === null || task.recurring) return [];
    return [{ task, days: Math.max(0, dayDiff(kyivDay(new Date(task.created)), scheduledDay(task)!)) }];
  });
  return { rows, median: reliableMedian(rows.map((r) => r.days)) };
}

export const dayDiff = (from: string, to: string) => Math.round((Date.parse(to) - Date.parse(from)) / 86_400_000);

// ── Навантаження і структура дня ─────────────────────────────────────────────

export function dayLoads(ds: Dataset, plan: Plan, range: Range) {
  const byDay = groupBy(plan.segments, (s) => s.part.day);
  return daysOf(range).map((day) => {
    const minutes = sum((byDay.get(day) ?? []).map(partMinutes));
    return { day, minutes, overloaded: minutes > ds.settings.overloadHours * 60 };
  });
}

function activeWindow(ds: Dataset, day: string) {
  return { start: localTime(day, ds.settings.activeStart).getTime(), end: localTime(day, ds.settings.activeEnd).getTime() };
}

/** Об'єднання блоків у межах активного дня ÷ активний день. */
export function coverage(ds: Dataset, plan: Plan, range: Range): number {
  const byDay = groupBy(plan.segments, (s) => s.part.day);
  let covered = 0;
  let active = 0;
  for (const day of daysOf(range)) {
    const window = activeWindow(ds, day);
    active += partMinutes(window);
    for (const s of byDay.get(day) ?? []) covered += Math.max(0, partMinutes({ start: Math.max(s.start, window.start), end: Math.min(s.end, window.end) }));
  }
  return active ? covered / active : 0;
}

/** Проміжки від 30 хвилин між блоками в межах активного дня. */
export function freeWindows(ds: Dataset, plan: Plan, day: string): Array<{ start: number; end: number }> {
  const window = activeWindow(ds, day);
  const segments = plan.segments.filter((s) => s.part.day === day).sort((a, b) => a.start - b.start);
  return segments.slice(1).flatMap((s, i) => {
    const gap = { start: Math.max(segments[i]!.end, window.start), end: Math.min(s.start, window.end) };
    return partMinutes(gap) >= 30 ? [gap] : [];
  });
}

export function structure(ds: Dataset, plan: Plan, range: Range) {
  const long = plan.parts.filter((p) => p.blockMinutes >= 60);
  const short = plan.parts.filter((p) => p.blockMinutes < 30);
  const days = [...groupBy(plan.segments, (s) => s.part.day)].map(([day, segments]) => ({ day, switches: countSwitches(segments) }));
  const windows = daysOf(range).flatMap((day) => freeWindows(ds, plan, day));
  return {
    long, short, days,
    longShare: ratio(sum(long.map((p) => p.own)), plan.minutes, plan.parts.length),
    /** У середньому на день із блоками. */
    shortPerDay: days.length ? short.length / days.length : null,
    switchesPerDay: days.length ? sum(days.map((d) => d.switches)) / days.length : null,
    freeMinutes: sum(windows.map(partMinutes)),
    freeCount: windows.length,
  };
}

/** Скільки разів за день наступний блок належить іншій сфері. */
function countSwitches(segments: Segment[]): number {
  const order = [...segments].sort((a, b) => a.start - b.start).map((s) => s.part.task.sphereId);
  return order.filter((sphere, i) => i > 0 && sphere !== order[i - 1]).length;
}

/** Хвилини плану [день тижня 0–6][година 0–23]. Не залежить від того, коли задачу відмічено. */
export function heatmap(plan: Plan): number[][] {
  const grid = Array.from({ length: 7 }, () => Array<number>(24).fill(0));
  for (const s of plan.segments) for (const c of hourCells(s)) grid[c.weekday]![c.hour]! += c.minutes;
  return grid;
}

export function hourCells(s: { start: number; end: number }) {
  const cells: Array<{ weekday: number; hour: number; minutes: number }> = [];
  for (let start = s.start; start < s.end; ) {
    const at = DateTime.fromMillis(start, { zone: ZONE });
    // Зсуви Києва цілі в годинах, тому межа години однакова в UTC.
    const end = Math.min(s.end, (Math.floor(start / 3_600_000) + 1) * 3_600_000);
    cells.push({ weekday: at.weekday - 1, hour: at.hour, minutes: partMinutes({ start, end }) });
    start = end;
  }
  return cells;
}

// ── Дисципліна відмічання ────────────────────────────────────────────────────

/** completedTime − dueDate. Це про звичку відмічати, а не про продуктивність. */
export function marking(ds: Dataset, range: Range) {
  const rows = scheduledIn(ds, range).filter(isBlock).flatMap((task) =>
    task.status === 2 && task.completed !== null ? [{ task, delay: (task.completed - task.due!) / 60_000 }] : []);
  const enough = rows.length >= MIN_RECORDS;
  const share = (test: (r: (typeof rows)[number]) => boolean) => ratio(rows.filter(test).length, rows.length);
  return {
    rows,
    medianMinutes: enough ? median(rows.map((r) => r.delay)) : null,
    otherDay: share((r) => kyivDay(new Date(r.task.completed!)) !== scheduledDay(r.task)),
    beforeStart: share((r) => r.task.completed! < r.task.start!),
    onTime: share((r) => Math.abs(r.delay) <= 15),
  };
}

