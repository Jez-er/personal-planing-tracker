import { formatDay, formatDecimal, formatDuration, formatPercent, NO_DATA, plural, pluralDays } from "../../../src/format.ts";
import type { Ratio } from "../../../src/metrics/model.ts";
import {
  completion, completionBySphere, dayLoads, estimateRatio, horizon, marking, morning, moves, structure, textEstimates,
} from "../../../src/metrics/planning.ts";
import { getPeriod, rowsHref, type SearchParams } from "../../context.ts";
import { Bars } from "../../ui/charts.tsx";
import { ChartTable, Empty, Num, PageTitle, Row, Section, sphereColor, Stat, Stats, Swatch, Table } from "../../ui/kit.tsx";
import { PeriodPicker } from "../../ui/period-picker.tsx";
import { trendRows, Trust } from "../../ui/sections.tsx";

const times = (value: number | null) => (value === null ? NO_DATA : `×${formatDecimal(value)}`);
const of = (r: Ratio) => `${r.part} з ${r.of}`;

export default async function PlanningPage({ searchParams }: { searchParams: SearchParams }) {
  const { ds, now, period, plan, planRows, facts } = await getPeriod(searchParams);
  const { range } = period;
  const done = completion(ds, range, now);
  const bySphere = completionBySphere(ds, range, now).filter((s) => s.byCount.of > 0).sort((a, b) => b.byCount.of - a.byCount.of);
  const plannedMorning = morning(ds, range, now);
  const estimate = estimateRatio(facts);
  const inText = textEstimates(ds, range);
  const moved = moves(ds, range);
  const ahead = horizon(ds, range);
  const loads = dayLoads(ds, plan, range);
  const shape = structure(ds, plan, range);
  const marks = marking(ds, range);
  const trend = trendRows(range, planRows, []);
  const daily = trend.length === loads.length;
  const sphereName = (id: number | null) => <span className="inline-flex items-center gap-2"><Swatch color={sphereColor(ds.spheres.get(id ?? 0))} />{ds.spheres.get(id ?? 0)?.name ?? "Без сфери"}</span>;
  const sphereKey = (id: number | null) => ({ sphere: String(id ?? "none") });

  return (
    <>
      <PageTitle title="Планування" />
      <PeriodPicker period={period} path="/planning" />
      <Stats>
        <Stat label="Виконання, задачі" value={formatPercent(done.byCount.value)} note={of(done.byCount)} href={rowsHref("settled", period)} hint="Завершені ÷ (завершені + скасовані + прострочені)." />
        <Stat label="Виконання, час" value={formatPercent(done.byMinutes.value)} note={`${formatDuration(done.byMinutes.part)} з ${formatDuration(done.byMinutes.of)}`} href={rowsHref("settled", period)} hint="Те саме, але зважено за плановою тривалістю блоків." />
        <Stat label="Ранковий план" value={formatPercent(plannedMorning.rate.value)} note={plannedMorning.days ? `${of(plannedMorning.rate)}, ${plural(plannedMorning.days, "знімок", "знімки", "знімків")}${plannedMorning.lateDays ? `, із запізненням ${plannedMorning.lateDays}` : ""}` : "знімків ще немає"}
          href={rowsHref("morning", period)} hint="Задачі зі знімка ранкового плану, зроблені того ж дня ÷ усі задачі знімка, час яких минув." />
        <Stat label="Додано протягом дня" value={plannedMorning.added.length} href={rowsHref("added", period)} hint="Задачі дня, яких не було в ранковому знімку. Рахуються лише дні зі знімком." />
        <Stat label="Скасовано" value={formatPercent(done.cancelledShare.value)} note={of(done.cancelledShare)} href={rowsHref("cancelled", period)} hint="Задачі зі статусом «не буду робити» ÷ (завершені + скасовані + прострочені)." />
      </Stats>

      <Section title="Виконання за сферами">
        {bySphere.length === 0 ? <Empty>За цей період ще немає задач, час яких минув.</Empty> : (
          <Table head={["Сфера", "Виконання", "Завершено", "Скасовано", "Прострочено"]}>
            {bySphere.map((s) => <Row key={s.sphereId} cells={[
              sphereName(s.sphereId), formatPercent(s.byCount.value),
              ...(["done", "cancelled", "overdue"] as const).map((k) => <Num key={k} href={rowsHref(k, period, sphereKey(s.sphereId))}>{s[k].length}</Num>),
            ]} />)}
          </Table>
        )}
      </Section>

      <Section title="Коефіцієнт оцінки" note={<>×1 — блок зайняв стільки, скільки було в плані, ×1,5 — у півтора раза більше. <Trust facts={facts} period={period} /></>}
        hint="Медіана «факт ÷ план» лише для підтверджених і виміряних блоків. Потрібно щонайменше 5 блоків. Припущення не враховуються: там факт дорівнює плану за визначенням.">
        {estimate.rows.length === 0 ? <Empty>Підтверджених блоків ще немає. Вони з&apos;являться після «Огляду дня».</Empty> : (
          <Table head={["Сфера", "Медіана", "Блоків"]}>
            {estimate.bySphere.map((s) => <Row key={s.sphereId} cells={[sphereName(s.sphereId), times(s.median), <Num key="n" href={rowsHref("estimate", period, sphereKey(s.sphereId))}>{s.rows.length}</Num>]} />)}
            <Row strong cells={["Усі сфери", times(estimate.median), <Num key="n" href={rowsHref("estimate", period)}>{estimate.rows.length}</Num>]} />
          </Table>
        )}
      </Section>

      <Section title="Оцінка в тексті проти блоку" hint="З опису задачі береться перша згадка тривалості («~2 год», «30 хв») і порівнюється з блоком. Медіана — «блок ÷ оцінка», від 5 задач.">
        {inText.rows.length === 0 ? <Empty>Задач з оцінкою в описі за цей період немає.</Empty> : (
          <p>Блок ÷ оцінка в тексті: <b className="font-semibold">{times(inText.median)}</b>, <Num href={rowsHref("textEstimate", period)}>{plural(inText.rows.length, "задача", "задачі", "задач")}</Num>.
            {" "}Блок коротший за оцінку: {inText.rows.filter((r) => r.block < r.estimate).length}.</p>
        )}
      </Section>

      <Section title="Перенесення" note={ds.journalSince ? `Рахується лише від ${formatDay(ds.journalSince)}, коли застосунок почав вести журнал. TickTick старих дат не зберігає.` : "Журнал почнеться з першої синхронізації."}
        hint="Скільки разів задача переїхала на інший день. Зміна часу в межах дня та повторювані задачі не враховуються. Два перенесення між синхронізаціями видно як одне.">
        {moved.total === 0 ? <Empty>За цей період перенесень не помічено.</Empty> : (
          <Table head={["Задача", "Перенесень"]}>
            {moved.byTask.slice(0, 10).map((m) => <Row key={m.task.id} cells={[m.task.title, <Num key="n" href={rowsHref("moved", period, { task: m.task.id })}>{m.count}</Num>]} />)}
            <Row strong cells={["Разом", <Num key="n" href={rowsHref("moved", period)}>{moved.total}</Num>]} />
          </Table>
        )}
      </Section>

      <Section title="Навантаження" note={`Дні понад ${ds.settings.overloadHours} год: ${loads.filter((d) => d.overloaded).length}. Поріг змінюється в налаштуваннях.`} hint="Години в блоках за день, накладання пораховано один раз.">
        {plan.minutes === 0 ? <Empty>За цей період блоків немає.</Empty> : (
          <>
            <Bars rows={trend} series={[{ key: "plan", name: "План", color: "var(--accent)" }]} label="Запланований час, години" unit=" год" {...(daily ? { limit: { value: ds.settings.overloadHours, name: `Поріг ${ds.settings.overloadHours} год` } } : {})} />
            <ChartTable head={["Період", "План"]} rows={trend.map((r) => [<Num key="l" href={r.href!}>{r.title}</Num>, r.texts!.plan])} />
          </>
        )}
      </Section>

      <Section title="Структура дня" hint="Довжина блоків показує лише те, як поділено час, а не концентрацію. Перемикання — перехід до блоку іншої сфери.">
        <Table head={["Показник", "Значення"]}>
          <Row cells={["Частка часу в блоках від 60 хвилин", <Num key="v" href={rowsHref("long", period)}>{formatPercent(shape.longShare.value)}</Num>]} />
          <Row cells={["Блоків до 30 хвилин на день", <Num key="v" href={rowsHref("short", period)}>{shape.shortPerDay === null ? NO_DATA : formatDecimal(shape.shortPerDay)}</Num>]} />
          <Row cells={["Перемикань між сферами на день", <Num key="v" href={rowsHref("plan", period)}>{shape.switchesPerDay === null ? NO_DATA : formatDecimal(shape.switchesPerDay)}</Num>]} />
          <Row cells={["Вільні вікна від 30 хвилин", <Num key="v" href={rowsHref("free", period)}>{shape.freeCount ? `${shape.freeCount}, разом ${formatDuration(shape.freeMinutes)}` : "немає"}</Num>]} />
          <Row cells={["Від створення задачі до її блоку, медіана", <Num key="v" href={rowsHref("horizon", period)}>{ahead.median === null ? NO_DATA : pluralDays(Math.round(ahead.median))}</Num>]} />
        </Table>
      </Section>

      <Section title="Коли ти відмічаєш задачі" note="Це про звичку ставити позначку, а не про продуктивність." hint="Час відмітки в TickTick мінус запланований кінець блоку.">
        <Table head={["Показник", "Значення"]}>
          <Row cells={["Медіанна затримка відмітки", <Num key="v" href={rowsHref("marking", period)}>{marks.medianMinutes === null ? NO_DATA : formatDuration(marks.medianMinutes)}</Num>]} />
          {([["Відмічено в інший день", marks.otherDay], ["Відмічено до початку блоку", marks.beforeStart], ["У межах 15 хвилин від кінця", marks.onTime]] as const).map(([name, r]) =>
            <Row key={name} cells={[name, <Num key="v" href={rowsHref("marking", period)}>{formatPercent(r.value)}{r.of > 0 && ` (${of(r)})`}</Num>]} />)}
        </Table>
      </Section>
    </>
  );
}
