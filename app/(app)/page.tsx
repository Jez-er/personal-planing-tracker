import { formatDuration, formatPercent, pluralDays } from "../../src/format.ts";
import { evaluateGoal, periodStart } from "../../src/metrics/goals.ts";
import { totalMinutes } from "../../src/metrics/facts.ts";
import { insights } from "../../src/metrics/insights.ts";
import { completion, coverage, dayLoads } from "../../src/metrics/planning.ts";
import { loadGoals } from "../../src/queries/dataset.ts";
import { getPeriod, getToday, rowsHref, type SearchParams } from "../context.ts";
import { getDb } from "../db.ts";
import { Bars } from "../ui/charts.tsx";
import { GoalProgress } from "../ui/goal-card.tsx";
import { ChartTable, Delta, Empty, Num, PageTitle, Section, Stat, Stats, TextLink } from "../ui/kit.tsx";
import { PeriodPicker } from "../ui/period-picker.tsx";
import { PLAN_FACT, SphereTime, trendRows, Trust } from "../ui/sections.tsx";

export default async function OverviewPage({ searchParams }: { searchParams: SearchParams }) {
  const c = await getPeriod(searchParams);
  const { ds, now, period, plan, planRows, facts, previousFacts } = c;
  if (ds.tasks.length === 0) {
    return <><PageTitle title="Огляд" /><p className="mt-6">Даних ще немає. Вони з&apos;являться після першої синхронізації з TickTick.</p><TextLink href="/settings/sync">Перевірити стан синхронізації</TextLink></>;
  }
  const done = completion(ds, period.range, now);
  const before = completion(ds, period.previous, c.beforeNow);
  const loads = dayLoads(ds, plan, period.range);
  const overloaded = loads.filter((d) => d.overloaded).length;
  const total = totalMinutes(facts);
  const trend = trendRows(period.range, planRows, facts);
  const goals = (await loadGoals(getDb())).filter((g) => !g.archivedOn).flatMap((goal) => {
    const result = evaluateGoal(ds, goal, periodStart(goal.period, getToday()), now);
    return result ? [{ goal, result }] : [];
  });
  const notes = insights({ ds, range: period.range, now, previous: period.previous, previousNow: c.beforeNow, facts, previousFacts, loads, comparedTo: c.comparedTo });

  return (
    <>
      <PageTitle title="Огляд" />
      <PeriodPicker period={period} path="/" />
      <Stats>
        <Stat label="Фактичний час" value={formatDuration(total)} href={rowsHref("fact", period)} note={<Delta minutes={total - totalMinutes(previousFacts)} to={c.comparedTo} />}
          hint="Підтверджені хвилини, далі фокус-сесії, далі план завершених блоків. Якщо період ще триває, порівнюємо з тим самим моментом попереднього." />
        <Stat label="У плані" value={formatDuration(plan.minutes)} href={rowsHref("plan", period)} hint="Об'єднання всіх блоків із годинами: час, де блоки накладаються, пораховано один раз." />
        <Stat label="Виконання плану" value={formatPercent(done.byCount.value)} href={rowsHref("settled", period)}
          note={<>{done.byCount.part} з {done.byCount.of}{before.byCount.value !== null && `, було ${formatPercent(before.byCount.value)}`}</>} hint="Завершені ÷ (завершені + скасовані + прострочені), за кількістю задач." />
        <Stat label="Покриття плануванням" value={formatPercent(coverage(ds, plan, period.range))} href={rowsHref("plan", period)}
          hint={`Час у блоках у межах активного дня (${ds.settings.activeStart}–${ds.settings.activeEnd}) ÷ весь активний день.`} />
        <Stat label="Перевантажено" value={pluralDays(overloaded)} href={rowsHref("overload", period)} hint={`Дні, де блоки разом займають понад ${ds.settings.overloadHours} год.`} />
      </Stats>

      <Section title="Час за сферами" note={<><Trust facts={facts} period={period} /> Зміна вказана {c.comparedTo}.</>}
        hint="Кожна хвилина належить одному блоку — найкоротшому з активних. Тому сума сфер дорівнює загальному часу.">
        {planRows.length || facts.length ? <SphereTime ds={ds} period={period} plan={planRows} facts={facts} previous={previousFacts} /> : <Empty>За цей період блоків немає.</Empty>}
      </Section>

      <div className="grid gap-x-12 lg:grid-cols-2">
        <Section title="Цілі зараз" aside={<TextLink href="/goals">Усі цілі</TextLink>}>
          {goals.length ? <div className="space-y-5">{goals.map((g) => <GoalProgress key={g.goal.id} {...g} />)}</div> : <Empty>Цілей ще немає. Створи першу на екрані «Цілі».</Empty>}
        </Section>
        <Section title="Спостереження" hint="Прості правила за даними періоду. З'являються, лише якщо в основі є щонайменше 5 записів.">
          {notes.length ? <ul className="space-y-2">{notes.map((n) => <li key={n.text}><Num href={rowsHref(n.set, period, n.filter)}>{n.text}</Num></li>)}</ul> : <Empty>Помітних змін немає або даних замало.</Empty>}
        </Section>
      </div>

      {trend.length > 1 && (
        <Section title="Тренд" note={<Trust facts={facts} period={period} />}>
          <Bars rows={trend} series={PLAN_FACT} label="План і факт за періодами, години" unit=" год" />
          <ChartTable head={["Період", "Факт", "План"]} rows={trend.map((r) => [<Num key="l" href={r.href!}>{r.title}</Num>, r.texts!.fact, r.texts!.plan])} />
        </Section>
      )}
    </>
  );
}
