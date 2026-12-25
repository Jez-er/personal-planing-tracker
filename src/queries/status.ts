import { and, count, desc, eq, gt, gte, isNotNull, isNull, lt, sql } from "drizzle-orm";
import type { Db } from "../db/client.ts";
import { dayPlanItems, dayPlanSnapshots, focusSessions, habits, projects, settings, syncRuns, taskChanges, tasks } from "../db/schema.ts";
import { addDays, dayBounds } from "../time/kyiv.ts";

export async function loadStatus(db: Db) {
  const lastSuccess = async (...extra: Parameters<typeof and>) =>
    (await db.select().from(syncRuns).where(and(eq(syncRuns.status, "success"), ...extra)).orderBy(desc(syncRuns.finishedAt)).limit(1))[0] ?? null;
  const [taskTotals] = await db.select({
    total: count(), missing: count(tasks.missingSince), oldest: sql<string | null>`min(${tasks.startDate})`,
  }).from(tasks);
  const [changes] = await db.select({ total: count() }).from(taskChanges);

  return {
    lastSuccess: await lastSuccess(),
    lastFull: await lastSuccess(eq(syncRuns.kind, "full")),
    runs: await db.select().from(syncRuns).orderBy(desc(syncRuns.id)).limit(10),
    tasks: { total: taskTotals!.total, missing: taskTotals!.missing, oldest: taskTotals!.oldest ? new Date(taskTotals!.oldest) : null },
    changes: changes!.total,
    snapshots: await db.select({ day: dayPlanSnapshots.day, takenAt: dayPlanSnapshots.takenAt, late: dayPlanSnapshots.late, items: count(dayPlanItems.taskId) })
      .from(dayPlanSnapshots).leftJoin(dayPlanItems, eq(dayPlanItems.day, dayPlanSnapshots.day))
      .groupBy(dayPlanSnapshots.day).orderBy(desc(dayPlanSnapshots.day)).limit(7),
  };
}

/** Коротко для шапки кожної сторінки. */
export async function loadSyncState(db: Db, now: Date) {
  const [worker] = await db.select().from(settings).where(eq(settings.key, "worker"));
  const heartbeat = worker?.value as { at: string; hasToken: boolean } | undefined;
  const runs = await db.select({ status: syncRuns.status, error: syncRuns.error }).from(syncRuns).orderBy(desc(syncRuns.id)).limit(3);
  const [success] = await db.select({ at: syncRuns.finishedAt }).from(syncRuns).where(eq(syncRuns.status, "success")).orderBy(desc(syncRuns.finishedAt)).limit(1);
  const running = runs.some((r) => r.status === "running");
  const last = runs.find((r) => r.status === "success" || r.status === "failed");
  let problem: string | null = null;
  if (heartbeat?.hasToken === false) problem = "Немає токена TickTick. Додай TICKTICK_API_TOKEN у файл .env і виконай docker compose up -d.";
  // Під час довгої синхронізації worker не оновлює позначку, тому дивимося і на запущені.
  else if (!running && (!heartbeat || now.getTime() - Date.parse(heartbeat.at) > 60_000)) problem = "Фонова синхронізація не працює. Перевір: docker compose logs worker.";
  else if (last?.status === "failed") problem = `Остання синхронізація не вдалася: ${last.error ?? "невідома помилка"}.`.replace("..", ".");
  return {
    problem,
    lastSuccess: success?.at ?? null,
    busy: running || runs.some((r) => r.status === "queued"),
    hasFocus: (await db.select({ id: focusSessions.id }).from(focusSessions).limit(1)).length > 0,
    hasHabits: (await db.select({ id: habits.id }).from(habits).limit(1)).length > 0,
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
