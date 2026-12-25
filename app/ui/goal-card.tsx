import type { Goal, GoalResult } from "../../src/metrics/goals.ts";
import { Meter } from "./kit.tsx";
import { goalText, metText } from "./sections.tsx";

export function GoalProgress({ goal, result }: { goal: Goal; result: GoalResult }) {
  return (
    <div>
      <p className="flex justify-between gap-4"><span className="font-medium">{goal.name}</span><span className="text-muted text-sm">{goal.period === "week" ? "тиждень" : "місяць"}, {metText(result)}</span></p>
      <div className="my-1.5"><Meter value={result.done} planned={result.planned} max={result.version.target} over={result.met === false} label={goalText(result)} /></div>
      <p className="text-muted text-sm">{goalText(result)}</p>
    </div>
  );
}
