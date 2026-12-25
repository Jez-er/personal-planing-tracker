import { and, count, desc, eq, gt, gte, isNotNull, isNull, lt, sql } from "drizzle-orm";
import type { Db } from "../db/client.ts";
import { dayPlanItems, dayPlanSnapshots, projects, settings, syncRuns, taskChanges, tasks } from "../db/schema.ts";
import { addDays, dayBounds } from "../time/kyiv.ts";

export async function loadStatus(db: Db, now: Date) {
  const lastSuccess = async (...extra: Parameters<typeof and>) =>
    (await db.select().from(syncRuns).where(and(eq(syncRuns.status, "success"), ...extra)).orderBy(desc(syncRuns.finishedAt)).limit(1))[0] ?? null;
  const [worker] = await db.select().from(settings).where(eq(settings.key, "worker"));
  const heartbeat = worker?.value as { at: string; hasToken: boolean } | undefined;
  const [taskTotals] = await db.select({
    total: count(), missing: count(tasks.missingSince), oldest: sql<string | null>`min(${tasks.startDate})`,
  }).from(tasks);
  const [changes] = await db.select({ total: count(), since: sql<string | null>`min(${taskChanges.noticedAt})` }).from(taskChanges);

  return {
    hasToken: heartbeat?.hasToken ?? null,
    lastSuccess: await lastSuccess(),
    lastFull: await lastSuccess(eq(syncRuns.kind, "full")),
    runs: await db.select().from(syncRuns).orderBy(desc(syncRuns.id)).limit(10),
    tasks: { total: taskTotals!.total, missing: taskTotals!.missing, oldest: taskTotals!.oldest ? new Date(taskTotals!.oldest) : null },
    changes: changes!.total,
    snapshots: await db.select({ day: dayPlanSnapshots.day, takenAt: dayPlanSnapshots.takenAt, late: dayPlanSnapshots.late, items: count(dayPlanItems.taskId) })
      .from(dayPlanSnapshots).leftJoin(dayPlanItems, eq(dayPlanItems.day, dayPlanSnapshots.day))
      .groupBy(dayPlanSnapshots.day).orderBy(desc(dayPlanSnapshots.day)).limit(7),
    // Під час довгої синхронізації worker не оновлює позначку, тому дивимося і на запущені.
    workerAlive: heartbeat !== undefined && now.getTime() - Date.parse(heartbeat.at) < 60_000,
  };
}

/** Завершені блоки з годинами, що почалися цього тижня, за списками. Накладання тут не враховано. */
export async function completedBlocks(db: Db, monday: string) {
  const minutes = sql<number>`sum(extract(epoch from ${tasks.dueDate} - ${tasks.startDate}) / 60)::float8`;
  return db.select({ list: projects.name, projectId: tasks.projectId, blocks: count(), minutes })
    .from(tasks).leftJoin(projects, eq(projects.id, tasks.projectId))
    .where(and(
      eq(tasks.status, 2), eq(tasks.isAllDay, false), isNotNull(tasks.startDate), gt(tasks.dueDate, tasks.startDate),
      gte(tasks.startDate, dayBounds(monday).start), lt(tasks.startDate, dayBounds(addDays(monday, 7)).start), isNull(tasks.missingSince),
    ))
    .groupBy(tasks.projectId, projects.name).orderBy(desc(minutes));
}
