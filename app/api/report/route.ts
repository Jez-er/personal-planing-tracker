import type { NextRequest } from "next/server";
import { loadDataset, loadGoals } from "../../../src/queries/dataset.ts";
import { reportFileName, weeklyMarkdown, weeklyReport } from "../../../src/report/weekly.ts";
import { kyivDay } from "../../../src/time/kyiv.ts";
import { parsePeriod } from "../../../src/time/period.ts";
import { getDb } from "../../db.ts";
import { goalText, metText } from "../../ui/sections.tsx";

export const dynamic = "force-dynamic";

export async function GET(request: NextRequest): Promise<Response> {
  const now = Date.now();
  const period = parsePeriod({ p: "week", d: request.nextUrl.searchParams.get("d") ?? undefined }, kyivDay(new Date(now)));
  const report = weeklyReport(await loadDataset(getDb()), await loadGoals(getDb()), period, now);
  return new Response(weeklyMarkdown(report, goalText, metText), {
    headers: { "Content-Type": "text/markdown; charset=utf-8", "Content-Disposition": `attachment; filename="${reportFileName(report)}"` },
  });
}
