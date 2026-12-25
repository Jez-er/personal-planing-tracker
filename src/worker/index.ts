import { and, desc, eq, isNotNull } from "drizzle-orm";
import { createDb, createPool, runMigrations, WORKER_LOCK, type Db } from "../db/client.ts";
import { dayPlanSnapshots, settings, syncRuns, type SyncRun } from "../db/schema.ts";
import { executeSync } from "../sync/run.ts";
import { createClient } from "../ticktick/client.ts";
import { kyivDay } from "../time/kyiv.ts";
import { dueSync } from "./schedule.ts";

const TICK_MS = 3_000;
const DEFAULT_SNAPSHOT_TIME = "04:00";

const token = process.env.TICKTICK_API_TOKEN?.trim() ?? "";
const client = token ? createClient({ token }) : null;
const pool = createPool();
await runMigrations(pool);
const db = createDb(pool);

// Другий worker чекає: одночасно працює лише одна синхронізація.
const lock = await pool.connect();
lock.on("error", () => process.exit(1)); // блокування втрачено, контейнер перезапуститься
await lock.query("select pg_advisory_lock($1)", [WORKER_LOCK]);
await db.update(syncRuns).set({ status: "failed", finishedAt: new Date(), error: "Перервано зупинкою застосунку" })
  .where(eq(syncRuns.status, "running"));
console.log(client ? "Worker запущено" : "Worker запущено без токена: додай TICKTICK_API_TOKEN у .env");

for (const signal of ["SIGTERM", "SIGINT"] as const) process.on(signal, () => process.exit(0));

for (;;) {
  try {
    await tick();
  } catch (error) {
    console.error("Помилка worker:", error);
  }
  await new Promise((resolve) => setTimeout(resolve, TICK_MS));
}

async function tick(): Promise<void> {
  const now = new Date();
  const heartbeat = { at: now.toISOString(), hasToken: client !== null };
  await db.insert(settings).values({ key: "worker", value: heartbeat })
    .onConflictDoUpdate({ target: settings.key, set: { value: heartbeat } });

  if (!client) {
    await db.update(syncRuns).set({ status: "failed", finishedAt: now, error: "Немає токена TickTick" }).where(eq(syncRuns.status, "queued"));
    return;
  }
  const snapshotTime = await readSnapshotTime(db);
  const run = (await claimQueued(db, now)) ?? (await claimScheduled(db, now, snapshotTime));
  if (!run) return;
  console.log(`Синхронізація #${run.id} (${run.kind}, ${run.trigger})`);
  if (await executeSync({ db, client, snapshotTime }, run)) console.log(`Синхронізація #${run.id} завершена`);
}

async function claimQueued(db: Db, now: Date): Promise<SyncRun | undefined> {
  const [run] = await db.update(syncRuns).set({ status: "running", startedAt: now }).where(eq(syncRuns.status, "queued")).returning();
  return run;
}

async function claimScheduled(db: Db, now: Date, snapshotTime: string): Promise<SyncRun | undefined> {
  const last = async (...conditions: Parameters<typeof and>) => {
    const [row] = await db.select({ at: syncRuns.startedAt }).from(syncRuns)
      .where(and(isNotNull(syncRuns.startedAt), ...conditions)).orderBy(desc(syncRuns.startedAt)).limit(1);
    return row?.at ?? null;
  };
  const kind = dueSync({
    now,
    snapshotTime,
    lastAttempt: await last(),
    lastFullAttempt: await last(eq(syncRuns.kind, "full")),
    lastFullSuccess: await last(eq(syncRuns.kind, "full"), eq(syncRuns.status, "success")),
    hasSnapshotToday: (await db.select().from(dayPlanSnapshots).where(eq(dayPlanSnapshots.day, kyivDay(now)))).length > 0,
  });
  if (!kind) return undefined;
  const [run] = await db.insert(syncRuns).values({ kind, trigger: "schedule", status: "running", requestedAt: now, startedAt: now }).returning();
  return run;
}

async function readSnapshotTime(db: Db): Promise<string> {
  const [row] = await db.select().from(settings).where(eq(settings.key, "snapshotTime"));
  return typeof row?.value === "string" && /^([01]\d|2[0-3]):[0-5]\d$/.test(row.value) ? row.value : DEFAULT_SNAPSHOT_TIME;
}
