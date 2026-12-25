import { drizzle } from "drizzle-orm/node-postgres";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import type { PgDatabase, PgQueryResultHKT } from "drizzle-orm/pg-core";
import pg from "pg";
import * as schema from "./schema.ts";

/** Спільний тип для Postgres у застосунку і PGlite у тестах. */
export type Db = PgDatabase<PgQueryResultHKT, typeof schema>;

const MIGRATION_LOCK = 7_401_001;
export const WORKER_LOCK = 7_401_002;

export function createPool(): pg.Pool {
  const connectionString = process.env.DATABASE_URL;
  if (!connectionString) throw new Error("Немає DATABASE_URL");
  const pool = new pg.Pool({ connectionString, max: 5 });
  // Без обробника розрив з'єднання у спокої зупинив би весь процес.
  pool.on("error", (error) => console.error("З'єднання з базою розірвано:", error.message));
  return pool;
}

export const createDb = (pool: pg.Pool): Db => drizzle(pool, { schema }) as unknown as Db;

/** web і worker стартують одночасно, тому міграції йдуть під блокуванням. */
export async function runMigrations(pool: pg.Pool): Promise<void> {
  const client = await pool.connect();
  try {
    await client.query("select pg_advisory_lock($1)", [MIGRATION_LOCK]);
    await migrate(drizzle(client), { migrationsFolder: "drizzle" });
  } finally {
    await client.query("select pg_advisory_unlock($1)", [MIGRATION_LOCK]).catch(() => {});
    client.release();
  }
}
