import { createPool, runMigrations } from "../src/db/client.ts";
import { restoreBackup } from "../src/backup/backup.ts";

const pool = createPool();
try {
  await runMigrations(pool);
  const counts = await restoreBackup(pool, process.stdin);
  console.log("Копію відновлено:");
  console.table(counts);
} catch (error) {
  console.error("Не вдалося відновити копію, база не змінилася:", error instanceof Error ? error.message : error);
  process.exitCode = 1;
} finally {
  await pool.end();
}
