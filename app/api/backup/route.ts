import { Readable } from "node:stream";
import { createBackup } from "../../../src/backup/backup.ts";
import { kyivDay } from "../../../src/time/kyiv.ts";
import { getPool } from "../../db.ts";

export const dynamic = "force-dynamic";

export function GET(): Response {
  return new Response(Readable.toWeb(createBackup(getPool())) as ReadableStream, {
    headers: { "Content-Type": "application/gzip", "Content-Disposition": `attachment; filename="planner-backup-${kyivDay(new Date())}.ndjson.gz"` },
  });
}
