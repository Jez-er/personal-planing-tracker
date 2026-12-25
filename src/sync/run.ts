import { eq } from "drizzle-orm";
import type { Db } from "../db/client.ts";
import { syncRuns, type SyncRun } from "../db/schema.ts";
import { ApiError, type TickTickClient } from "../ticktick/client.ts";
import { collect } from "./collect.ts";
import { diagnose } from "./diagnostics.ts";
import { takeSnapshotIfDue } from "./snapshot.ts";
import { store } from "./store.ts";

export interface SyncContext {
  db: Db;
  client: TickTickClient;
  snapshotTime: string;
  clock?: () => Date;
}

/** Виконує запуск, який вже позначено як running. Помилка записується в базу, а не кидається далі. */
export async function executeSync({ db, client, snapshotTime, clock = () => new Date() }: SyncContext, run: SyncRun): Promise<boolean> {
  const startedAt = run.startedAt!;
  const requestsBefore = client.requestCount();
  try {
    const data = await collect(client, run.kind, startedAt);
    const result = await store(db, data, run.kind, startedAt);
    await takeSnapshotIfDue(db, clock(), snapshotTime, startedAt);
    await db.update(syncRuns).set({
      status: "success",
      finishedAt: clock(),
      warnings: data.warnings,
      stats: {
        ...result,
        requests: client.requestCount() - requestsBefore,
        ...(run.kind === "full" ? { diagnostics: diagnose(data) } : {}),
      },
    }).where(eq(syncRuns.id, run.id));
    return true;
  } catch (error) {
    console.error(`Синхронізація #${run.id} не вдалася:`, error);
    await db.update(syncRuns).set({ status: "failed", finishedAt: clock(), error: describe(error) }).where(eq(syncRuns.id, run.id));
    return false;
  }
}

function describe(error: unknown): string {
  if (error instanceof ApiError && error.status === 401) {
    return "TickTick не прийняв токен (401). Створи новий токен, онови .env і перезапусти застосунок.";
  }
  // Помилка бази містить параметри запиту, тобто назви задач: в інтерфейс іде лише перший рядок.
  const message = error instanceof Error ? error.message : String(error);
  return message.startsWith("Failed query") ? "Помилка запису в базу. Подробиці в журналі worker." : message.slice(0, 300);
}
