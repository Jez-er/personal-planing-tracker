import { formatDay, formatDayShort, formatDecimal, formatPercent, NO_DATA, pluralDays } from "../../../src/format.ts";
import { backlog, lifetime, progress, weeklyFlow } from "../../../src/metrics/backlog.ts";
import { kyivDay, addDays } from "../../../src/time/kyiv.ts";
import { getDataset, getNow, getToday, rowsHref } from "../../context.ts";
import { Bars } from "../../ui/charts.tsx";
import { ChartTable, Empty, Meter, Num, PageTitle, Row, Section, Stat, Stats, Table } from "../../ui/kit.tsx";

export default async function BacklogPage() {
  const ds = await getDataset();
  const now = getNow();
  const today = getToday();
  const b = backlog(ds, now);
  const flow = weeklyFlow(ds, now);
  const range = { from: flow[0]!.week, to: addDays(today, 1) };
  const window = { query: `p=custom&from=${range.from}&to=${today}` };
  const week = (from: string) => ({ query: `p=week&d=${from}` });
  const life = lifetime(ds, range);
  const items = progress(ds);
  const net = flow.reduce((a, w) => a + w.created - w.completed, 0);
  const age = (days: number | null) => (days === null ? NO_DATA : pluralDays(Math.round(days)));

  return (
    <>
      <PageTitle title="Беклог" note={`Відкриті задачі станом на ${formatDay(today)}`} />
      <Stats>
        <Stat label="Відкриті" value={b.tasks.length} href={rowsHref("open", window)} />
        <Stat label="Без дати" value={b.noDate.length} href={rowsHref("noDate", window)} />
        <Stat label="Прострочені" value={b.overdue.length} href={rowsHref("late", window)} hint="Відкриті задачі, запланований час яких минув." />
        <Stat label="Медіанний вік" value={age(b.medianAge)} href={rowsHref("open", window)} hint="Днів від створення задачі до сьогодні. Половина відкритих задач старші." />
        <Stat label="Час життя" value={age(life.median)} href={rowsHref("lifetime", window)} hint="Медіана днів від створення до відмітки про завершення за 12 тижнів. У днях, бо час відмітки неточний. Без повторюваних задач." />
      </Stats>

      <Section title="Створено проти завершено" note={`За 12 тижнів ${net === 0 ? "створено стільки ж, скільки завершено" : `${net > 0 ? "створено" : "завершено"} на ${Math.abs(net)} більше, ніж ${net > 0 ? "завершено" : "створено"}`}. Скасовані входять у створені, але не в завершені.`} hint="Створені рахуються за датою створення, завершені — за датою відмітки.">
        <Bars rows={flow.map((w) => ({ label: formatDayShort(w.week), title: `Тиждень від ${formatDayShort(w.week)}`, href: rowsHref("completed", week(w.week)), values: { created: w.created, completed: w.completed } }))}
          series={[{ key: "completed", name: "Завершено", color: "var(--accent)" }, { key: "created", name: "Створено", color: "var(--track)" }]} label="Створені й завершені задачі за тижнями" />
        <ChartTable head={["Тиждень від", "Створено", "Завершено"]} rows={flow.map((w) => [formatDay(w.week), <Num key="c" href={rowsHref("created", week(w.week))}>{w.created}</Num>, <Num key="d" href={rowsHref("completed", week(w.week))}>{w.completed}</Num>])} />
      </Section>

      <Section title="За списками">
        {b.byList.length === 0 ? <Empty>Відкритих задач немає.</Empty> : (
          <Table head={["Список", "Відкриті", "Без дати", "Прострочені", "Медіанний вік"]}>
            {b.byList.map((l) => <Row key={l.projectId} cells={[l.name,
              <Num key="o" href={rowsHref("open", window, { list: l.projectId })}>{l.tasks.length}</Num>,
              <Num key="n" href={rowsHref("noDate", window, { list: l.projectId })}>{l.noDate.length}</Num>,
              <Num key="l" href={rowsHref("late", window, { list: l.projectId })}>{l.overdue.length}</Num>, age(l.medianAge)]} />)}
          </Table>
        )}
      </Section>

      <Section title="Найстаріші відкриті" note="Без повторюваних задач.">
        {b.oldest.length === 0 ? <Empty>Відкритих задач немає.</Empty> : (
          <Table head={["Задача", "Список", "Створено", "Вік"]}>
            {b.oldest.map((t) => <Row key={t.id} cells={[t.title || "Без назви", t.projectName, formatDay(kyivDay(new Date(t.created!))), age(b.age(t))]} />)}
          </Table>
        )}
      </Section>

      <Section title="Прогрес великих задач" hint="Завершені підзадачі та пункти чекліста ÷ усі. Скасовані підзадачі не враховуються.">
        {items.length === 0 ? <Empty>Відкритих задач із підзадачами або чеклістом немає.</Empty> : (
          <ul className="space-y-4">
            {items.slice(0, 20).map((p) => (
              <li key={p.task.id}>
                <p className="flex justify-between gap-4"><span>{p.task.title}</span><span className="text-muted tabular-nums">{formatDecimal(p.done)} з {formatDecimal(p.total)}</span></p>
                <div className="mt-1"><Meter value={p.done} max={p.total} label={`${p.task.title}: ${formatPercent(p.done / p.total)}`} /></div>
              </li>
            ))}
          </ul>
        )}
        {items.length > 20 && <p className="mt-3"><Num href={rowsHref("progress", window)}>Усі {items.length}</Num></p>}
      </Section>
    </>
  );
}
