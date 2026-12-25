import { formatDay, formatDuration, formatPercent, pluralDays } from "../../../src/format.ts";
import { focusStats, habitStats } from "../../../src/metrics/habits.ts";
import { loadHabits } from "../../../src/queries/dataset.ts";
import { getPeriod, getToday, rowsHref, type SearchParams } from "../../context.ts";
import { getDb } from "../../db.ts";
import { Empty, PageTitle, Row, Section, Stat, Stats, Table } from "../../ui/kit.tsx";
import { PeriodPicker } from "../../ui/period-picker.tsx";

export default async function FocusPage({ searchParams }: { searchParams: SearchParams }) {
  const { ds, now, period } = await getPeriod(searchParams);
  const habits = await loadHabits(getDb());
  const focus = focusStats(ds, period.range, now);
  return (
    <>
      <PageTitle title="Фокус і звички" />
      <PeriodPicker period={period} path="/focus" />
      {ds.focus.length > 0 && (
        <Stats>
          <Stat label="Фокус" value={formatDuration(focus.minutes)} href={rowsHref("measured", period)} hint="Тривалість фокус-сесій без пауз." />
          <Stat label="Середня сесія" value={focus.average === null ? "немає сесій" : formatDuration(focus.average)} />
          <Stat label="Блоки цих задач" value={formatDuration(focus.planned)} hint="Планова тривалість блоків задач, над якими були фокус-сесії." />
        </Stats>
      )}
      {habits.length > 0 && (
        <Section title="Звички" hint="Виконані дні ÷ дні, коли звичка очікувалася, від першої відмітки. Для звичок без визначених днів відсоток і серія не рахуються.">
          {habits.some((h) => h.firstDay) ? (
            <Table head={["Звичка", "Виконано", "Частка", "Серія"]}>
              {habits.filter((h) => !h.archived || h.firstDay).map((h) => {
                const s = habitStats(h, period.range, getToday());
                return <Row key={h.id} cells={[`${h.name}${h.archived ? " (архів)" : ""}`, s.expected === null ? pluralDays(s.done) : `${s.done} з ${s.expected}`, s.share === null ? "–" : formatPercent(s.share), s.streak === null ? "–" : pluralDays(s.streak)]} />;
              })}
            </Table>
          ) : <Empty>Відміток ще немає станом на {formatDay(getToday())}.</Empty>}
        </Section>
      )}
    </>
  );
}
