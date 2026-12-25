import { loadStatus } from "../../../src/queries/status.ts";
import { diagnosticsReport } from "../../../src/queries/diagnostics-report.ts";
import { getDb } from "../../db.ts";

export const dynamic = "force-dynamic";

export async function GET(): Promise<Response> {
  const { lastFull } = await loadStatus(getDb(), new Date());
  if (!lastFull?.stats?.diagnostics) return new Response("Повної звірки ще не було.", { status: 404 });
  return new Response(diagnosticsReport(lastFull), { headers: { "Content-Type": "text/plain; charset=utf-8" } });
}
