import { createHash } from "node:crypto";
import { and, getTableColumns, inArray, isNull, lt, notInArray, sql, type SQL } from "drizzle-orm";
import type { PgTable } from "drizzle-orm/pg-core";
import type { Db } from "../db/client.ts";
import * as s from "../db/schema.ts";
import { allDayDate } from "../time/kyiv.ts";
import { diffTask } from "./changes.ts";
import type { Collected, CollectedTask, SyncKind } from "./collect.ts";
import { idTime } from "./diagnostics.ts";

type Tx = Parameters<Parameters<Db["transaction"]>[0]>[0];

export interface StoreResult {
  tasks: number;
  newTasks: number;
  changes: number;
  markedMissing: number;
}

/** Записує все однією транзакцією. Повторний запуск із тими самими даними нічого не додає. */
export async function store(db: Db, data: Collected, kind: SyncKind, seenAt: Date): Promise<StoreResult> {
  return db.transaction(async (tx) => {
    const seen = { lastSeenAt: seenAt };
    await storeRaw(tx, data, seenAt);
    await upsert(tx, s.projectGroups, data.groups.map((g) => ({ ...g, ...seen })), ["id"]);
    await upsert(tx, s.projects, data.projects.map((p) => ({ ...p, ...seen })), ["id"]);
    await upsert(tx, s.columns, data.columns.map((c) => ({ ...c, ...seen })), ["id"]);
    await upsert(tx, s.tags, data.tags.map((t) => ({ ...t, ...seen })), ["name"]);
    const result = await storeTasks(tx, [...data.tasks.values()], seenAt);
    await upsert(tx, s.focusSessions, data.focus.map(({ tasks, ...f }) => ({ ...f, relatedTasks: tasks, ...seen })), ["id"]);

    const sections = new Map(data.habitSections.map((x) => [x.id, x.name]));
    await upsert(tx, s.habits, data.habits.map(({ sectionId, ...h }) => ({
      ...h, sectionName: sectionId ? (sections.get(sectionId) ?? null) : null, ...seen,
    })), ["id"]);
    await upsert(tx, s.habitCheckins, data.habitCheckins.flatMap((h) => h.checkins.map(({ stamp, ...c }) => ({
      habitId: h.habitId, day: String(stamp).replace(/^(\d{4})(\d\d)(\d\d)$/, "$1-$2-$3"), ...c, ...seen,
    }))), ["habitId", "day"]);

    const markedMissing = kind === "full" && !data.hasInvalidTasks ? await markMissing(tx, data, seenAt) : 0;
    return { ...result, markedMissing };
  });
}

async function storeRaw(tx: Tx, data: Collected, seenAt: Date): Promise<void> {
  const rows = data.raw.map((r) => ({
    ...r,
    hash: createHash("sha256").update(stableJson(r.payload)).digest("hex"),
    firstSeenAt: seenAt,
    lastSeenAt: seenAt,
  }));
  const unique = [...new Map(rows.map((r) => [`${r.entity}|${r.entityId}|${r.hash}`, r])).values()];
  for (const batch of chunks(unique)) {
    await tx.insert(s.rawPayloads).values(batch).onConflictDoUpdate({
      target: [s.rawPayloads.entity, s.rawPayloads.entityId, s.rawPayloads.hash],
      set: { lastSeenAt: seenAt },
    });
  }
}

async function storeTasks(tx: Tx, collected: CollectedTask[], seenAt: Date) {
  let newTasks = 0;
  let changes = 0;
  for (const batch of chunks(collected)) {
    const ids = batch.map((t) => t.parsed.id);
    const existing = new Map((await tx.select().from(s.tasks).where(inArray(s.tasks.id, ids))).map((t) => [t.id, t]));

    const rows = batch.map(({ parsed: { tags: _tags, items: _items, desc, ...task } }) => {
      const before = existing.get(task.id);
      const keepCreated = !task.createdTime && before?.createdTimeSource === "api";
      const createdTime = task.createdTime ?? (keepCreated ? before.createdTime : idTime(task.id));
      return {
        ...task,
        description: desc,
        allDayDate: task.isAllDay && task.startDate ? allDayDate(task.startDate, task.timeZone) : null,
        createdTime,
        createdTimeSource: createdTime ? (task.createdTime || keepCreated ? "api" as const : "derived" as const) : null,
        firstSeenAt: before?.firstSeenAt ?? seenAt,
        lastSeenAt: seenAt,
        missingSince: null,
      };
    });
    const journal = rows.flatMap((task) => {
      const before = existing.get(task.id);
      return before
        ? diffTask(before, task).map((c) => ({ ...c, taskId: task.id, recurring: task.repeatFlag !== null, noticedAt: seenAt }))
        : [];
    });

    await upsert(tx, s.tasks, rows, ["id"]);
    if (journal.length) await tx.insert(s.taskChanges).values(journal);
    await tx.delete(s.taskTags).where(inArray(s.taskTags.taskId, ids));
    await tx.delete(s.checklistItems).where(inArray(s.checklistItems.taskId, ids));
    await upsert(tx, s.taskTags, batch.flatMap((t) => t.parsed.tags.map((tag) => ({ taskId: t.parsed.id, tag }))), ["taskId", "tag"]);
    await upsert(tx, s.checklistItems, batch.flatMap((t) => t.parsed.items.map((i) => ({ ...i, taskId: t.parsed.id }))), ["taskId", "id"]);
    newTasks += rows.length - existing.size;
    changes += journal.length;
  }
  return { tasks: collected.length, newTasks, changes };
}

/** Задачі, яких повна звірка не побачила. Не видаляємо: історія має лишитися. */
async function markMissing(tx: Tx, data: Collected, seenAt: Date): Promise<number> {
  const conditions: SQL[] = [lt(s.tasks.lastSeenAt, seenAt), isNull(s.tasks.missingSince)];
  if (data.unverifiedProjects.size) conditions.push(notInArray(s.tasks.projectId, [...data.unverifiedProjects]));
  // Якщо Inbox прочитати не вдалося, висновки можна робити лише про відомі списки.
  if (!data.inboxVerified) conditions.push(inArray(s.tasks.projectId, data.projects.map((p) => p.id)));
  const rows = await tx.update(s.tasks).set({ missingSince: seenAt }).where(and(...conditions)).returning({ id: s.tasks.id });
  return rows.length;
}

async function upsert<T extends PgTable>(tx: Tx, table: T, rows: T["$inferInsert"][], key: string[]): Promise<void> {
  const columns = getTableColumns(table);
  const set = Object.fromEntries(
    Object.entries(columns).filter(([name]) => !key.includes(name)).map(([name, c]) => [name, sql`excluded.${sql.identifier(c.name)}`]),
  );
  const unique = [...new Map(rows.map((r) => [key.map((k) => (r as Record<string, unknown>)[k]).join("|"), r])).values()];
  const target = key.map((k) => columns[k]!);
  for (const batch of chunks(unique)) {
    const insert = tx.insert(table).values(batch as never);
    await (Object.keys(set).length
      ? insert.onConflictDoUpdate({ target, set: set as never })
      : insert.onConflictDoNothing());
  }
}

function* chunks<T>(rows: T[], size = 500): Generator<T[]> {
  for (let i = 0; i < rows.length; i += size) yield rows.slice(i, i + size);
}

/** JSON з відсортованими ключами: інший порядок полів у відповіді не створює нової версії. */
function stableJson(value: unknown): string {
  return JSON.stringify(value, (_key, v: unknown) =>
    v && typeof v === "object" && !Array.isArray(v)
      ? Object.fromEntries(Object.entries(v).sort(([a], [b]) => (a < b ? -1 : 1)))
      : v,
  );
}
