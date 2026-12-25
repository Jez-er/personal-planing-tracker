import { and, eq } from "drizzle-orm";
import type { Db } from "./db/client.ts";
import { blockActuals } from "./db/schema.ts";
import { allocate, splitByDay, type Part } from "./metrics/blocks.ts";
import { countedTasks, type Dataset } from "./metrics/model.ts";
import { addDays } from "./time/kyiv.ts";

/**
 * Блоки дня для огляду. own — скільки часу припадає на блок «за планом».
 * Скасовані й позначені «не робив» часу в інших не забирають, але самі
 * показують, скільки отримали б, якби відбулися: рішення можна змінити.
 */
export function reviewParts(ds: Dataset, day: string): Part[] {
  const parts = splitByDay(countedTasks(ds), { from: day, to: addDays(day, 1) });
  const skipped = new Set(ds.actuals.filter((a) => a.day === day && a.state === "skipped").map((a) => a.taskId));
  const happened = (p: Part) => p.task.status !== -1 && !skipped.has(p.task.id);
  for (const p of parts.filter((x) => !happened(x))) {
    const trial = { ...p };
    allocate([...parts.filter(happened).map((x) => ({ ...x })), trial]);
    p.own = trial.own;
  }
  allocate(parts.filter(happened));
  return parts.sort((a, b) => a.start - b.start || b.blockMinutes - a.blockMinutes);
}

/** minutes: null — «не робив», "plan" — як планував, число — скільки було насправді. */
export async function setActual(db: Db, ds: Dataset, taskId: string, day: string, minutes: number | "plan" | null, now: Date): Promise<void> {
  const part = reviewParts(ds, day).find((p) => p.task.id === taskId);
  if (!part) throw new Error("Такого блоку цього дня немає");
  const existing = ds.actuals.find((a) => a.taskId === taskId && a.day === day);
  const planned = Math.round(existing?.plannedMinutes ?? part.own);
  const value = minutes === "plan" ? planned : (minutes ?? 0);
  const state = minutes === null ? "skipped" as const : value === planned ? "as_planned" as const : "adjusted" as const;
  const row = { minutes: value, plannedMinutes: planned, state, updatedAt: now };
  await db.insert(blockActuals).values({ taskId, day, title: part.task.title, ...row })
    .onConflictDoUpdate({ target: [blockActuals.taskId, blockActuals.day], set: row });
}

/** Підтверджує як планував усі блоки дня, які вже закінчилися й ще не мають правки. */
export async function confirmDay(db: Db, ds: Dataset, day: string, now: Date): Promise<number> {
  const known = new Set(ds.actuals.filter((a) => a.day === day).map((a) => a.taskId));
  const rows = reviewParts(ds, day).filter((p) => !known.has(p.task.id) && p.task.status !== -1 && p.end <= now.getTime()).map((p) => ({
    taskId: p.task.id, day, title: p.task.title, minutes: Math.round(p.own), plannedMinutes: Math.round(p.own), state: "as_planned" as const, updatedAt: now,
  }));
  if (rows.length) await db.insert(blockActuals).values(rows).onConflictDoNothing();
  return rows.length;
}

export const clearActual = (db: Db, taskId: string, day: string) =>
  db.delete(blockActuals).where(and(eq(blockActuals.taskId, taskId), eq(blockActuals.day, day)));
