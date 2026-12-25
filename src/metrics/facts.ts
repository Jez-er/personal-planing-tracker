import { dayBounds, kyivDay } from "../time/kyiv.ts";
import { allocate, partMinutes, splitByDay, type Part, type Plan } from "./blocks.ts";
import { countedTasks, groupBy, isCounted, sum, type Dataset, type FocusSession, type Range } from "./model.ts";

/** confirmed — моя правка; measured — фокус-сесії; assumed — завершено, тож беремо план; planned — сам план. */
export type Source = "confirmed" | "measured" | "assumed" | "planned";

/** Хвилини однієї задачі за один день. */
export interface Entry {
  taskId: string | null;
  title: string;
  day: string;
  minutes: number;
  /** План тієї ж задачі на цей день, якщо він був. */
  planned: number | null;
  sphereId: number | null;
  projectId: string | null;
  projectName: string | null;
  tags: string[];
  source: Source;
}

const keyOf = (taskId: string, day: string) => `${taskId}|${day}`;

export const planEntries = (plan: Plan): Entry[] => plan.parts.map((p) => entry(p, p.own, "planned", p.own));

/**
 * Факт за джерелами: правка → фокус → «завершено, отже за планом» → 0.
 * Те, що ще не закінчилося на момент now, припущенням не стає.
 */
export function factsOf(ds: Dataset, range: Range, now: number): Entry[] {
  const today = kyivDay(new Date(now));
  const inRange = (day: string) => day >= range.from && day < range.to && day <= today;
  const parts = splitByDay(countedTasks(ds), range);
  const partByKey = new Map(parts.map((p) => [keyOf(p.task.id, p.day), p]));
  const actuals = ds.actuals.filter((a) => inRange(a.day));
  const actualByKey = new Map(actuals.flatMap((a) => (a.taskId ? [[keyOf(a.taskId, a.day), a] as const] : [])));
  const focus = focusMinutes(ds.focus, now);

  // План на день рахуємо до розподілу факту: allocate перезаписує own.
  allocate(parts);
  const plannedOwn = new Map(parts.map((p) => [p, p.own]));

  const entries: Entry[] = [];
  for (const a of actuals) {
    const task = a.taskId ? ds.byId.get(a.taskId) : undefined;
    const sphereId = task ? task.sphereId : a.sphereId;
    if (a.state === "skipped" || a.minutes <= 0 || !isCounted(ds, sphereId)) continue;
    entries.push({
      taskId: a.taskId, title: a.title ?? task?.title ?? "Видалена задача", day: a.day, minutes: a.minutes,
      planned: a.plannedMinutes, sphereId, projectId: task?.projectId ?? null, projectName: task?.projectName ?? null,
      tags: task?.tags ?? [], source: "confirmed",
    });
  }
  for (const [key, { taskId, day, minutes }] of focus) {
    if (actualByKey.has(key) || !inRange(day)) continue;
    const part = partByKey.get(key);
    const task = taskId ? ds.byId.get(taskId) : undefined;
    if (!isCounted(ds, task?.sphereId ?? null)) continue;
    entries.push({
      taskId, title: task?.title ?? "Фокус без задачі", day, minutes, planned: part ? plannedOwn.get(part)! : null,
      sphereId: task?.sphereId ?? null, projectId: task?.projectId ?? null, projectName: task?.projectName ?? null,
      tags: task?.tags ?? [], source: "measured",
    });
  }

  // Припущення отримують лише хвилини, не зайняті коротшими виконаними блоками.
  const happened = parts.filter((p) => {
    const key = keyOf(p.task.id, p.day);
    const actual = actualByKey.get(key);
    if (actual) return actual.state !== "skipped";
    return focus.has(key) || (p.task.status === 2 && p.end <= now);
  });
  allocate(happened);
  for (const p of happened) {
    const key = keyOf(p.task.id, p.day);
    if (!actualByKey.has(key) && !focus.has(key)) entries.push(entry(p, p.own, "assumed", plannedOwn.get(p)!));
  }
  return entries.filter((e) => e.minutes > 0);
}

function entry(p: Part, minutes: number, source: Source, planned: number): Entry {
  const { id, title, sphereId, projectId, projectName, tags } = p.task;
  return { taskId: id, title, day: p.day, minutes, planned, sphereId, projectId, projectName, tags, source };
}

/** Чисті хвилини фокусу за задачею й днем. Пауза розподіляється рівномірно по сесії. */
export function focusMinutes(sessions: FocusSession[], now: number) {
  const out = new Map<string, { taskId: string | null; day: string; minutes: number }>();
  for (const s of sessions) {
    if (s.end <= s.start || s.end > now) continue;
    const net = Math.max(0, 1 - (s.pauseSeconds * 1000) / (s.end - s.start));
    const pieces = s.segments.length ? s.segments : [{ taskId: s.taskId, start: s.start, end: s.end }];
    for (const piece of pieces) {
      for (let start = piece.start; start < piece.end; ) {
        const day = kyivDay(new Date(start));
        const end = Math.min(piece.end, dayBounds(day).end.getTime());
        const key = keyOf(piece.taskId ?? "", day);
        const row = out.get(key) ?? { taskId: piece.taskId, day, minutes: 0 };
        row.minutes += partMinutes({ start, end }) * net;
        out.set(key, row);
        start = end;
      }
    }
  }
  return out;
}

export const totalMinutes = (entries: Entry[]) => sum(entries.map((e) => e.minutes));

/** Частки джерел факту: скільки підтверджено, виміряно й припущено. */
export function trust(entries: Entry[]): Record<"confirmed" | "measured" | "assumed", number> {
  const total = totalMinutes(entries);
  const share = (source: Source) => (total ? totalMinutes(entries.filter((e) => e.source === source)) / total : 0);
  return { confirmed: share("confirmed"), measured: share("measured"), assumed: share("assumed") };
}

export type Dimension = "sphere" | "list" | "tag";

export interface GroupRow {
  key: string;
  name: string;
  plan: number;
  fact: number;
  previousFact: number;
}

/** Час за виміром. Для тегів хвилини задачі з кількома тегами входять у кожен із них. */
export function groupTime(ds: Dataset, dimension: Dimension, plan: Entry[], fact: Entry[], previousFact: Entry[]): GroupRow[] {
  const rows = new Map<string, GroupRow>();
  const add = (entries: Entry[], field: "plan" | "fact" | "previousFact") => {
    for (const e of entries) {
      for (const [key, name] of keysOf(ds, dimension, e)) {
        const row = rows.get(key) ?? { key, name, plan: 0, fact: 0, previousFact: 0 };
        row[field] += e.minutes;
        rows.set(key, row);
      }
    }
  };
  add(plan, "plan");
  add(fact, "fact");
  add(previousFact, "previousFact");
  return [...rows.values()].sort((a, b) => b.fact - a.fact || b.plan - a.plan || a.name.localeCompare(b.name, "uk"));
}

export function keysOf(ds: Dataset, dimension: Dimension, e: Pick<Entry, "sphereId" | "projectId" | "projectName" | "tags">): Array<[string, string]> {
  if (dimension === "sphere") return [e.sphereId === null ? ["none", "Без сфери"] : [String(e.sphereId), ds.spheres.get(e.sphereId)?.name ?? "Без сфери"]];
  if (dimension === "list") return [[e.projectId ?? "none", e.projectName ?? "Поза TickTick"]];
  return e.tags.length ? e.tags.map((t) => [t, t]) : [["none", "Без тегу"]];
}

export const minutesByDay = (entries: Entry[]) =>
  new Map([...groupBy(entries, (e) => e.day)].map(([day, rows]) => [day, totalMinutes(rows)]));
