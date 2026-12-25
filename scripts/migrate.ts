import { createDb, createPool, runMigrations } from "../src/db/client.ts";
import { ensureDefaultSpheres } from "../src/spheres/store.ts";

const pool = createPool();
await runMigrations(pool);
await ensureDefaultSpheres(createDb(pool));
await pool.end();
