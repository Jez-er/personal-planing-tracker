import { formatDecimal, formatDuration, formatPercent, NO_DATA, plural } from "../../../src/format.ts";
import { totalMinutes } from "../../../src/metrics/facts.ts";
import { loadGoals } from "../../../src/queries/dataset.ts";
import { weeklyReport } from "../../../src/report/weekly.ts";
import { parsePeriod } from "../../../src/time/period.ts";
import { getDataset, getNow, getToday, rowsHref, type SearchParams } from "../../context.ts";
import { getDb } from "../../db.ts";
import { primary, secondary } from "../../ui/buttons.ts";
import { GoalProgress } from "../../ui/goal-card.tsx";
import { Delta, Empty, Num, PageTitle, Section, Stat, Stats } from "../../ui/kit.tsx";
import { SphereTime, Trust } from "../../ui/sections.tsx";
import { planEntries } from "../../../src/metrics/facts.ts";

export default async function ReportPage({ searchParams }: { searchParams: SearchParams }) {
  const { d } = await searchParams;
  const [ds, goals] = await Promise.all([getDataset(), loadGoals(getDb())]);
  const period = parsePeriod({ p: "week", d }, getToday());
  const r = weeklyReport(ds, goals, period, getNow());
  const total = totalMinutes(r.facts);
  const week = (query: string) => `/report?${query}`;
  return (
    <>
      <PageTitle title={`Тиждень ${period.label}`} note={r.unfinished ? "Тиждень ще триває, порівняння — з тим самим моментом попереднього." : undefined}>
        <div className="flex flex-wrap items-center gap-2">
          <a href={week(period.previousQuery)} className={secondary} aria-label="Попередній тиждень">←</a>
          <a href={week(period.nextQuery)} className={secondary} aria-label="Наступний тиждень">→</a>
          <a href={`/api/report?d=${period.range.from}`} download className={primary}>Завантажити Markdown</a>
        </div>
      </PageTitle>
      <Stats>
        <Stat label="Фактичний час" value={formatDuration(total)} href={rowsHref("fact", period)} note={<Delta minutes={total - totalMinutes(r.previousFacts)} to={r.comparedTo} />} />
        <Stat label="Виконання плану" value={formatPercent(r.completion.byCount.value)} href={rowsHref("settled", period)} note={`минулого тижня ${formatPercent(r.previousCompletion.byCount.value)}`} hint="Завершені ÷ (завершені + скасовані + прострочені)." />
        <Stat label="Ранковий план" value={r.morning.days ? formatPercent(r.morning.rate.value) : "знімків немає"} href={rowsHref("morning", period)} note={r.morning.days ? `додано протягом дня: ${r.morning.added.length}` : undefined} />
        <Stat label="Коефіцієнт оцінки" value={r.estimate === null ? NO_DATA : `×${formatDecimal(r.estimate)}`} href={rowsHref("estimate", period)} hint="Медіана «факт ÷ план» за підтвердженими й виміряними блоками, від 5 блоків." />
        <Stat label="Створено / завершено" value={<><Num href={rowsHref("created", period)}>{r.created}</Num> / <Num href={rowsHref("completed", period)}>{r.completed}</Num></>} />
      </Stats>
      <Section title="Час за сферами" note={<Trust facts={r.facts} period={period} />}>
        {r.spheres.length ? <SphereTime ds={ds} period={period} plan={planEntries(r.plan)} facts={r.facts} previous={r.previousFacts} /> : <Empty>Цього тижня блоків не було.</Empty>}
      </Section>
      <div className="grid gap-x-12 lg:grid-cols-2">
        <Section title="Цілі">{r.goals.length ? <div className="space-y-5">{r.goals.map((g) => <GoalProgress key={g.goal.id} {...g} />)}</div> : <Empty>Цілей на цей тиждень немає.</Empty>}</Section>
        <Section title="Спостереження">{r.insights.length ? <ul className="space-y-2">{r.insights.map((n) => <li key={n.text}><Num href={rowsHref(n.set, period, n.filter)}>{n.text}</Num></li>)}</ul> : <Empty>Помітних змін немає або даних замало.</Empty>}</Section>
        <Section title="Перенесені задачі">{r.moves.byTask.length ? <ul className="space-y-1">{r.moves.byTask.slice(0, 5).map((m) => <li key={m.task.id} className="flex justify-between gap-4"><span>{m.task.title}</span><Num href={rowsHref("moved", period, { task: m.task.id })}>{plural(m.count, "раз", "рази", "разів")}</Num></li>)}</ul> : <Empty>Перенесень не помічено.</Empty>}</Section>
      </div>
    </>
  );
}
