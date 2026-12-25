import { formatDelta, formatDuration, formatPercent, plural, pluralDays } from "../format.ts";
import { completedIn, createdIn } from "../metrics/backlog.ts";
import { planOf } from "../metrics/blocks.ts";
import { factsOf, groupTime, planEntries, totalMinutes, trust } from "../metrics/facts.ts";
import { evaluateGoal, periodStart, type Goal } from "../metrics/goals.ts";
import { insights } from "../metrics/insights.ts";
import type { Dataset } from "../metrics/model.ts";
import { completion, dayLoads, estimateRatio, morning, moves } from "../metrics/planning.ts";
import { addDays, dayBounds } from "../time/kyiv.ts";
import { previousNow, type Period } from "../time/period.ts";

/** Дані тижневого звіту: екран і Markdown беруть ті самі числа. */
export function weeklyReport(ds: Dataset, goals: Goal[], period: Period, now: number) {
  const beforeNow = previousNow(period, now);
  const plan = planOf(ds, period.range);
  const facts = factsOf(ds, period.range, now);
  const previousFacts = factsOf(ds, period.previous, beforeNow);
  const loads = dayLoads(ds, plan, period.range);
  const comparedTo = "до минулого тижня";
  return {
    period, plan, facts, previousFacts, loads, comparedTo,
    unfinished: dayBounds(period.range.to).start.getTime() > now,
    spheres: groupTime(ds, "sphere", planEntries(plan), facts, previousFacts),
    completion: completion(ds, period.range, now),
    previousCompletion: completion(ds, period.previous, beforeNow),
    morning: morning(ds, period.range, now),
    moves: moves(ds, period.range),
    estimate: estimateRatio(facts).median,
    created: createdIn(ds, period.range).length,
    completed: completedIn(ds, period.range).length,
    goals: goals.filter((g) => !g.archivedOn || g.archivedOn >= period.range.from).flatMap((goal) => {
      // Місячна ціль: стан місяця, на який припадає кінець тижня.
      const result = evaluateGoal(ds, goal, periodStart(goal.period, addDays(period.range.to, -1)), now);
      return result ? [{ goal, result }] : [];
    }),
    insights: insights({ ds, range: period.range, now, previous: period.previous, previousNow: beforeNow, facts, previousFacts, loads, comparedTo }, 5),
  };
}

export type WeeklyReport = ReturnType<typeof weeklyReport>;

export function weeklyMarkdown(r: WeeklyReport, goalText: (result: WeeklyReport["goals"][number]["result"]) => string, metText: (result: WeeklyReport["goals"][number]["result"]) => string): string {
  const cell = (s: string) => s.replaceAll("\\", "\\\\").replaceAll("|", "\\|").replace(/[\r\n]+/g, " ");
  const table = (head: string[], rows: string[][]) => [head, head.map(() => "---"), ...rows].map((row) => `| ${row.map(cell).join(" | ")} |`).join("\n");
  const fact = totalMinutes(r.facts);
  const share = trust(r.facts);
  const c = r.completion.byCount;
  const list = (items: string[], empty: string) => (items.length ? items.map((i) => `- ${i.replace(/[\r\n]+/g, " ")}`).join("\n") : empty);
  return [
    `# Тиждень ${r.period.label}`,
    r.unfinished ? "Тиждень ще триває, порівняння — з тим самим моментом попереднього." : "",
    "## Підсумок",
    list([
      `Фактичний час: ${formatDuration(fact)} (${formatDelta(fact - totalMinutes(r.previousFacts))} ${r.comparedTo})`,
      `Звідки факт: підтверджено ${formatPercent(share.confirmed)}, виміряно ${formatPercent(share.measured)}, припущення ${formatPercent(share.assumed)}`,
      `У плані: ${formatDuration(r.plan.minutes)}`,
      `Виконання плану: ${formatPercent(c.value)} (${c.part} з ${c.of}), минулого тижня ${formatPercent(r.previousCompletion.byCount.value)}`,
      `Ранковий план: ${r.morning.days ? `${formatPercent(r.morning.rate.value)} (${r.morning.rate.part} з ${r.morning.rate.of}), додано протягом дня ${r.morning.added.length}` : "знімків немає"}`,
      `Задач створено ${r.created}, завершено ${r.completed}`,
      `Перевантажених днів: ${pluralDays(r.loads.filter((d) => d.overloaded).length)}`,
    ], ""),
    "## Час за сферами",
    r.spheres.length ? table(["Сфера", "Факт", "План", "Зміна факту"], r.spheres.map((s) => [s.name, formatDuration(s.fact), formatDuration(s.plan), formatDelta(s.fact - s.previousFact)])) : "Блоків не було.",
    "## Цілі",
    list(r.goals.map(({ goal, result }) => `${goal.name}: ${goalText(result)} — ${metText(result)}`), "Цілей немає."),
    "## Перенесення",
    list(r.moves.byTask.slice(0, 5).map((m) => `${m.task.title}: ${plural(m.count, "раз", "рази", "разів")}`), "Не помічено."),
    "## Спостереження",
    list(r.insights.map((i) => i.text), "Помітних змін немає або даних замало."),
  ].filter(Boolean).join("\n\n") + "\n";
}

export const reportFileName = (r: WeeklyReport) => `tyzhden-${r.period.range.from}.md`;
