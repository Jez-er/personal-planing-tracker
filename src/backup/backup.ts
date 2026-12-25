import { createGunzip, createGzip } from "node:zlib";
import { createInterface } from "node:readline";
import { Readable } from "node:stream";
import type pg from "pg";

const FORMAT = "planner-backup-1";
const BATCH = 500;

/** Порядок важливий: таблиці, на які посилаються інші, йдуть раніше. */
const TABLES = [
  "raw_payloads", "project_groups", "projects", "columns", "tags", "tasks", "task_tags", "checklist_items", "task_changes", "focus_sessions",
  "habits", "habit_checkins", "day_plan_snapshots", "day_plan_items", "sync_runs", "spheres", "sphere_rules", "sphere_assignments", "block_actuals",
  "goals", "goal_versions", "settings",
] as const;

const migrations = async (client: pg.ClientBase) =>
  (await client.query<{ hash: string }>("select hash from drizzle.__drizzle_migrations order by id")).rows.map((r) => r.hash);

/** Узгоджена копія всіх таблиць: стиснуті рядки JSON. Токена в базі немає, тож і в копії теж. */
export function createBackup(pool: pg.Pool): Readable {
  async function* lines() {
    const client = await pool.connect();
    try {
      await client.query("begin isolation level repeatable read read only");
      yield JSON.stringify({ format: FORMAT, createdAt: new Date().toISOString(), migrations: await migrations(client) }) + "\n";
      for (const table of TABLES) {
        await client.query(`declare rows cursor for select to_jsonb(t)::text as row from "${table}" t`);
        for (;;) {
          const { rows } = await client.query<{ row: string }>(`fetch ${BATCH} from rows`);
          if (rows.length === 0) break;
          // Рядки лишаються текстом: JSON.parse зіпсував би цілі, більші за 2^53.
          yield `{"table":"${table}","rows":[${rows.map((r) => r.row).join(",")}]}\n`;
        }
        await client.query("close rows");
      }
      yield JSON.stringify({ end: true }) + "\n";
    } finally {
      await client.query("rollback").catch(() => {});
      client.release();
    }
  }
  const source = Readable.from(lines());
  const gzip = createGzip();
  // Обірвана копія має завершитися помилкою, а не виглядати як ціла.
  source.on("error", (error) => gzip.destroy(error));
  gzip.on("close", () => source.destroy());
  return source.pipe(gzip);
}

/** Відновлює копію однією транзакцією і лише в базу без задач, щоб нічого не перезаписати. */
export async function restoreBackup(pool: pg.Pool, input: Readable): Promise<Record<string, number>> {
  const client = await pool.connect();
  try {
    await client.query("begin");
    const { rows: [state] } = await client.query<{ busy: boolean }>("select exists(select 1 from tasks) or exists(select 1 from block_actuals) or exists(select 1 from goals) as busy");
    if (state!.busy) throw new Error("База не порожня. Копію можна відновити лише в чисту базу.");
    await client.query(`truncate ${TABLES.map((t) => `"${t}"`).join(", ")} restart identity cascade`);

    const counts: Record<string, number> = {};
    let header = false;
    let complete = false;
    const gunzip = createGunzip();
    input.on("error", (error) => gunzip.destroy(error));
    for await (const line of createInterface({ input: input.pipe(gunzip), crlfDelay: Infinity })) {
      const data = JSON.parse(line) as { format?: string; migrations?: string[]; table?: string; rows?: unknown[]; end?: boolean };
      if (!header) {
        if (data.format !== FORMAT) throw new Error("Це не резервна копія застосунку.");
        if (JSON.stringify(data.migrations) !== JSON.stringify(await migrations(client))) throw new Error("Копію зроблено іншою версією застосунку. Віднови її тією ж версією, а потім онови.");
        header = true;
      } else if (data.end) {
        complete = true;
      } else {
        const table = TABLES.find((t) => t === data.table);
        if (!table) throw new Error("У копії невідома таблиця.");
        await client.query(`insert into "${table}" select * from jsonb_populate_recordset(null::"${table}", $1::jsonb -> 'rows')`, [line]);
        counts[table] = (counts[table] ?? 0) + data.rows!.length;
      }
    }
    if (!complete) throw new Error("Копія обривається на середині.");
    // Лічильники id мають продовжитися після відновлених рядків.
    for (const table of ["raw_payloads", "task_changes", "sync_runs", "spheres", "sphere_rules", "block_actuals", "goals"]) {
      await client.query(`select setval(pg_get_serial_sequence('${table}', 'id'), coalesce(max(id), 1), max(id) is not null) from "${table}"`);
    }
    await client.query("commit");
    return counts;
  } catch (error) {
    await client.query("rollback").catch(() => {});
    throw error;
  } finally {
    client.release();
  }
}
