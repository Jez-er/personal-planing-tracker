import { addDays, dayBounds, kyivDay } from "../time/kyiv.ts";
import { countedTasks, groupBy, sum, type Dataset, type Range, type Task } from "./model.ts";

const MINUTE = 60_000;
/** Довший запис — це період («відпустка»), а не блок роботи. */
const MAX_BLOCK = 24 * 60 * MINUTE;

/** Частина блоку в межах одного дня. */
export interface Part {
  task: Task;
  day: string;
  start: number;
  end: number;
  /** Тривалість усього блоку, хв. */
  blockMinutes: number;
  /** Хвилини, що дісталися цьому блоку після розподілу накладань. */
  own: number;
}

export interface Segment {
  part: Part;
  start: number;
  end: number;
}

export const isBlock = (t: Task): t is Task & { start: number; due: number } =>
  !t.isAllDay && t.start !== null && t.due !== null && t.due > t.start && t.due - t.start <= MAX_BLOCK;

export const blockMinutes = (t: Task) => (isBlock(t) ? (t.due - t.start) / MINUTE : 0);
export const partMinutes = (p: { start: number; end: number }) => (p.end - p.start) / MINUTE;

/** Ділить блоки на частини за днями. Блок через північ дає дві частини. */
export function splitByDay(tasks: Task[], range: Range): Part[] {
  const from = dayBounds(range.from).start.getTime();
  const to = dayBounds(range.to).start.getTime();
  const parts: Part[] = [];
  for (const task of tasks) {
    if (!isBlock(task) || task.due <= from || task.start >= to) continue;
    for (let start = Math.max(task.start, from); start < Math.min(task.due, to); ) {
      const day = kyivDay(new Date(start));
      const end = Math.min(task.due, dayBounds(day).end.getTime());
      parts.push({ task, day, start, end, blockMinutes: blockMinutes(task), own: 0 });
      start = end;
    }
  }
  return parts;
}

/**
 * Кожна хвилина дістається одному блоку — найкоротшому з активних, бо він конкретніший.
 * За однакової тривалості перемагає той, що почався пізніше, далі — за id.
 */
export function allocate(parts: Part[]): Segment[] {
  const segments: Segment[] = [];
  for (const day of groupBy(parts, (p) => p.day).values()) {
    const edges = [...new Set(day.flatMap((p) => [p.start, p.end]))].sort((a, b) => a - b);
    for (let i = 0; i + 1 < edges.length; i++) {
      const [start, end] = [edges[i]!, edges[i + 1]!];
      const owner = day.filter((p) => p.start <= start && p.end >= end).sort(moreSpecific)[0];
      if (!owner) continue;
      const last = segments.at(-1);
      if (last?.part === owner && last.end === start) last.end = end;
      else segments.push({ part: owner, start, end });
    }
  }
  for (const part of parts) part.own = 0;
  for (const s of segments) s.part.own += partMinutes(s);
  return segments;
}

const moreSpecific = (a: Part, b: Part) =>
  a.blockMinutes - b.blockMinutes || b.task.start! - a.task.start! || (a.task.id < b.task.id ? -1 : 1);

export interface Plan {
  parts: Part[];
  segments: Segment[];
  /** Об'єднання всіх блоків, хв. */
  minutes: number;
  /** На скільки проста сума блоків більша за об'єднання. */
  overlapMinutes: number;
}

/** Усе, що стояло в розкладі: виконане, скасоване й відкрите. */
export function planOf(ds: Dataset, range: Range): Plan {
  const parts = splitByDay(countedTasks(ds), range);
  const segments = allocate(parts);
  const minutes = sum(segments.map(partMinutes));
  return { parts, segments, minutes, overlapMinutes: sum(parts.map(partMinutes)) - minutes };
}

export function daysOf(range: Range): string[] {
  const days: string[] = [];
  for (let day = range.from; day < range.to; day = addDays(day, 1)) days.push(day);
  return days;
}
