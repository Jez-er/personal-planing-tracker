import { createPool, runMigrations } from "../src/db/client.ts";

const pool = createPool();
await runMigrations(pool);
await pool.end();
