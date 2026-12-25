import type { NextRequest } from "next/server";
import { exportTasks, toCsv } from "../../../src/export.ts";
import { loadDataset, loadGoals } from "../../../src/queries/dataset.ts";
import { exportSpheres } from "../../../src/spheres/store.ts";
import { kyivDay } from "../../../src/time/kyiv.ts";
import { getDb } from "../../db.ts";

export const dynamic = "force-dynamic";

const file = (body: string, type: string, name: string) =>
  new Response(body, { headers: { "Content-Type": `${type}; charset=utf-8`, "Content-Disposition": `attachment; filename="${name}"` } });

export async function GET(request: NextRequest): Promise<Response> {
  const db = getDb();
  const day = kyivDay(new Date());
  const format = request.nextUrl.searchParams.get("format");
  if (format === "spheres") return file(JSON.stringify(await exportSpheres(db), null, 2), "application/json", "spheres.json");
  const ds = await loadDataset(db);
  if (format === "csv") return file(toCsv(exportTasks(ds)), "text/csv", `planner-${day}.csv`);
  if (format !== "json") return new Response("Невідомий формат", { status: 400 });
  const { actuals, moves, snapshots, focus, settings } = ds;
  return file(JSON.stringify({ exportedAt: new Date().toISOString(), tasks: exportTasks(ds), spheres: (await exportSpheres(db)).spheres, goals: await loadGoals(db), actuals, moves, snapshots, focus, settings }, null, 2), "application/json", `planner-${day}.json`);
}
