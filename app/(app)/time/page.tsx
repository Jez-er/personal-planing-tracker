import Link from "next/link";
import { formatDay, formatDayShort, formatDuration, formatPercent } from "../../../src/format.ts";
import { factsOf, groupTime, planEntries, totalMinutes, type Dimension } from "../../../src/metrics/facts.ts";
import { planOf } from "../../../src/metrics/blocks.ts";
import { heatmap } from "../../../src/metrics/planning.ts";
import { addDays, weekStart } from "../../../src/time/kyiv.ts";
import { getPeriod, getToday, rowsHref, type SearchParams } from "../../context.ts";
import { Bars, type ChartRow } from "../../ui/charts.tsx";
import { ChartTable, Delta, Empty, Num, PageTitle, Row, Section, sphereColor, Swatch, Table } from "../../ui/kit.tsx";
import { PeriodPicker } from "../../ui/period-picker.tsx";
import { Trust } from "../../ui/sections.tsx";

const DIMENSIONS: Array<[Dimension, string]> = [["sphere", "Сфери"], ["list", "Списки"], ["tag", "Теги"]];
const WEEKDAYS = ["Пн", "Вт", "Ср", "Чт", "Пт", "Сб", "Нд"];
const WEEKS = 8;

export default async function TimePage({ searchParams }: { searchParams: SearchParams }) {
  const c = await getPeriod(searchParams);
  const { ds, now, period, plan, planRows, facts, previousFacts } = c;
  const dimension = DIMENSIONS.find(([d]) => d === c.search.by)?.[0] ?? "sphere";
  const rows = groupTime(ds, dimension, planRows, facts, previousFacts);
  const total = totalMinutes(facts);

  // Баланс дивимося за останні тижні до кінця періоду, інакше один тиждень ні з чим порівняти.
  const lastDay = addDays(period.range.to, -1);
  const lastWeek = weekStart(lastDay < getToday() ? lastDay : getToday());
  const weeks = Array.from({ length: WEEKS }, (_, i) => addDays(lastWeek, (i - WEEKS + 1) * 7));
  const balanceRange = { from: weeks[0]!, to: addDays(lastWeek, 7) };
  const balance = [...planEntries(planOf(ds, balanceRange))];
  const balanceFacts = factsOf(ds, balanceRange, now);
  const usesFact = balanceFacts.length > 0;
  const source = usesFact ? balanceFacts : balance;
  const inWeek = (week: string) => source.filter((e) => e.day >= week && e.day < addDays(week, 7));
  const used = new Set(source.map((e) => e.sphereId));
  // Фіксований порядок сфер: сусідні кольори перевірено на розрізнення.
  const series = [...ds.spheres.values()].filter((s) => s.counted && used.has(s.id)).sort((a, b) => (a.slot ?? 99) - (b.slot ?? 99))
    .map((s) => ({ key: String(s.id), name: s.name, color: sphereColor(s) }));
  if (used.has(null)) series.push({ key: "none", name: "Без сфери", color: "var(--s0)" });
  const weekRows = weeks.flatMap((week): ChartRow[] => {
    const groups = groupTime(ds, "sphere", [], inWeek(week), []);
    const sumWeek = groups.reduce((a, g) => a + g.fact, 0);
    return sumWeek === 0 ? [] : [{
      label: formatDayShort(week), title: `Тиждень від ${formatDay(week)}: ${formatDuration(sumWeek)}`, href: `/time?p=week&d=${week}`,
      values: Object.fromEntries(groups.map((g) => [g.key, g.fact / sumWeek])),
      texts: Object.fromEntries(groups.map((g) => [g.key, `${formatPercent(g.fact / sumWeek)}, ${formatDuration(g.fact)}`])),
    }];
  });

  const grid = heatmap(plan);
  const max = Math.max(...grid.flat());
  const firstHour = Math.min(7, ...grid.flatMap((r) => { const h = r.findIndex((m) => m > 0); return h < 0 ? [] : [h]; }));
  const hours = Array.from({ length: 24 - firstHour }, (_, i) => i + firstHour);

  return (
    <>
      <PageTitle title="Час" />
      <PeriodPicker period={period} path="/time" extra={dimension === "sphere" ? "" : `&by=${dimension}`} />

      <Section title="Розподіл часу" note={<Trust facts={facts} period={period} />}
        hint="Кожна хвилина належить найкоротшому з активних блоків. У розрізі тегів час задачі з кількома тегами входить у кожен із них, тому сума може бути більшою."
        aside={<nav aria-label="Розріз" className="flex gap-4 text-sm">{DIMENSIONS.map(([d, name]) => (
          <Link key={d} href={`/time?${period.query}&by=${d}`} aria-current={d === dimension ? "true" : undefined} className={d === dimension ? "border-accent border-b-2 font-medium" : "text-muted"}>{name}</Link>))}</nav>}>
        {rows.length === 0 ? <Empty>За цей період блоків немає.</Empty> : (
          <Table head={[DIMENSIONS.find(([d]) => d === dimension)![1], "Факт", "Частка", "План", `Зміна ${c.comparedTo}`]}>
            {rows.map((r) => {
              const filter = { [dimension]: r.key };
              const lists = dimension === "sphere" ? groupTime(ds, "list", planRows.filter((e) => String(e.sphereId ?? "none") === r.key), facts.filter((e) => String(e.sphereId ?? "none") === r.key), []) : [];
              return (
                <Row key={r.key} cells={[
                  lists.length ? (
                    <details key="n">
                      <summary className="cursor-pointer"><span className="inline-flex items-center gap-2"><Swatch color={sphereColor(ds.spheres.get(Number(r.key)))} />{r.name}</span></summary>
                      <ul className="mt-2 space-y-1 pl-4 text-sm">
                        {lists.map((l) => <li key={l.key}><Num href={rowsHref("fact", period, { ...filter, list: l.key })}>{l.name}</Num> <span className="text-muted">факт {formatDuration(l.fact)}, план <Num href={rowsHref("plan", period, { ...filter, list: l.key })}>{formatDuration(l.plan)}</Num></span></li>)}
                      </ul>
                    </details>
                  ) : r.name,
                  <Num key="f" href={rowsHref("fact", period, filter)}>{formatDuration(r.fact)}</Num>,
                  total ? formatPercent(r.fact / total) : "–",
                  <Num key="p" href={rowsHref("plan", period, filter)}>{formatDuration(r.plan)}</Num>,
                  <Delta key="d" minutes={r.fact - r.previousFact} />,
                ]} />
              );
            })}
            {dimension !== "tag" && <Row strong cells={["Разом", formatDuration(total), "", formatDuration(plan.minutes), <Delta key="d" minutes={total - totalMinutes(previousFacts)} />]} />}
          </Table>
        )}
      </Section>

      <Section title="Баланс сфер за тижнями" note={usesFact ? <>Частки фактичного часу за останні {WEEKS} тижнів. <Trust facts={balanceFacts} period={{ ...period, query: `p=custom&from=${balanceRange.from}&to=${addDays(balanceRange.to, -1)}` }} /></> : "Факту ще немає, тому показано частки плану."}>
        {weekRows.length === 0 ? <Empty>За ці тижні блоків немає.</Empty> : (
          <>
            <Bars rows={weekRows} series={series} label="Частки сфер за тижнями" horizontal stacked percent />
            <ChartTable head={["Тиждень від", ...series.map((s) => s.name)]} rows={weekRows.map((r) => [r.label, ...series.map((s) => r.texts![s.key] ?? "–")])} />
          </>
        )}
      </Section>

      <Section title="Коли заплановано час" note="За запланованим часом. Час відмітки в TickTick сюди не входить: він не показує, коли ти працював." hint="Сума хвилин плану для кожної години дня тижня за вибраний період.">
        {max <= 0 ? <Empty>За цей період блоків немає.</Empty> : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-2xl table-fixed border-separate border-spacing-0.5 text-center text-xs">
              <thead><tr className="text-muted"><th className="w-8" />{hours.map((h) => <th key={h} className="font-normal tabular-nums">{h}</th>)}</tr></thead>
              <tbody>{grid.map((row, weekday) => (
                <tr key={weekday}>
                  <th className="text-muted font-normal">{WEEKDAYS[weekday]}</th>
                  {hours.map((h) => {
                    const minutes = row[h]!;
                    const step = minutes === 0 ? 0 : Math.ceil((minutes / max) * 5);
                    const text = `${WEEKDAYS[weekday]}, ${h}:00: ${formatDuration(minutes)}`;
                    return <td key={h} className="h-8 rounded-sm p-0" style={{ background: `var(--h${step})` }}>{minutes > 0 && <Link className="block size-full" href={rowsHref("plan", period, { weekday: String(weekday), hour: String(h) })} title={text} aria-label={text} />}</td>;
                  })}
                </tr>
              ))}</tbody>
            </table>
            <p className="text-muted mt-2 flex items-center gap-1.5 text-sm">0 {[0, 1, 2, 3, 4, 5].map((s) => <span key={s} aria-hidden className="size-4 rounded-sm" style={{ background: `var(--h${s})` }} />)} {formatDuration(max)}</p>
          </div>
        )}
      </Section>
    </>
  );
}
