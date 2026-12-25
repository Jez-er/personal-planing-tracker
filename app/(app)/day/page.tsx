import { formatDuration, formatPercent, formatTime } from "../../../src/format.ts";
import { partMinutes } from "../../../src/metrics/blocks.ts";
import { totalMinutes } from "../../../src/metrics/facts.ts";
import { toRef } from "../../../src/metrics/model.ts";
import { dayLoads, freeWindows, morning, scheduledDay } from "../../../src/metrics/planning.ts";
import { reviewParts } from "../../../src/review.ts";
import { addDays } from "../../../src/time/kyiv.ts";
import { getPeriod, getToday, rowsHref, type SearchParams } from "../../context.ts";
import { goToDay } from "../../actions.ts";
import { secondary } from "../../ui/buttons.ts";
import { Empty, Num, PageTitle, Section, sphereColor, Stat, Stats, Swatch, TextLink } from "../../ui/kit.tsx";
import { DayReview, type ReviewItem } from "../../ui/day-review.tsx";
import { Trust } from "../../ui/sections.tsx";
import { Timeline } from "../../ui/timeline.tsx";

const OUTCOMES = [["done", "Зроблено"], ["moved", "Перенесено"], ["cancelled", "Скасовано"], ["overdue", "Не зроблено"], ["pending", "Попереду"]] as const;

export default async function DayPage({ searchParams }: { searchParams: SearchParams }) {
  const search = await searchParams;
  const today = getToday();
  // Без дати відкриваємо вчора: саме цей день час підтверджувати.
  const d = typeof search.d === "string" ? search.d : addDays(today, -1);
  const c = await getPeriod(Promise.resolve({ p: "day", d }));
  const { ds, now, period, plan, facts } = c;
  const day = period.range.from;
  const parts = reviewParts(ds, day);
  const actuals = new Map(ds.actuals.filter((a) => a.day === day && a.taskId).map((a) => [a.taskId!, a]));
  const free = freeWindows(ds, plan, day);
  const snapshot = morning(ds, period.range, now);
  const allDay = ds.tasks.filter((t) => t.isAllDay && !t.missing && scheduledDay(t) === day);
  const load = dayLoads(ds, plan, period.range)[0]!;
  const measured = new Map(facts.filter((e) => e.source === "measured").map((e) => [e.taskId, e.minutes]));

  const items = parts.map((p): ReviewItem => {
    const actual = actuals.get(p.task.id);
    return {
      taskId: p.task.id, title: p.task.title, time: `${formatTime(p.start)}–${formatTime(p.end)}`, color: sphereColor(ds.spheres.get(p.task.sphereId ?? 0)),
      sphere: ds.spheres.get(p.task.sphereId ?? 0)?.name ?? "Без сфери", planned: actual?.plannedMinutes ?? Math.round(p.own),
      measured: measured.has(p.task.id) ? Math.round(measured.get(p.task.id)!) : null, status: p.task.status, future: p.end > now,
      state: actual?.state === "unplanned" ? null : (actual?.state ?? null), minutes: actual?.minutes ?? null, comment: actual?.comment ?? "",
    };
  });
  const known = new Set(parts.map((p) => p.task.id));
  const extra = ds.actuals.filter((a) => a.day === day && (a.taskId === null || !known.has(a.taskId)));

  return (
    <>
      <PageTitle title="День" note={period.label}>
        <nav aria-label="День" className="flex flex-wrap items-center gap-2">
          <TextLink href={`/day?d=${addDays(day, -1)}`}>← Попередній</TextLink>
          <form action={goToDay} className="flex gap-2"><input type="date" name="d" key={day} defaultValue={day} aria-label="Дата" /><button className={secondary}>Відкрити</button></form>
          <TextLink href={`/day?d=${addDays(day, 1)}`}>Наступний →</TextLink>
        </nav>
      </PageTitle>
      <Stats>
        <Stat label="У плані" value={formatDuration(plan.minutes)} href={rowsHref("plan", period)} note={load.overloaded ? `Понад поріг ${ds.settings.overloadHours} год` : undefined} hint="Об'єднання блоків: накладання пораховано один раз." />
        <Stat label="Факт" value={formatDuration(totalMinutes(facts))} href={rowsHref("fact", period)} note={<Trust facts={facts} period={period} />} />
        <Stat label="Накладання" value={formatDuration(plan.overlapMinutes)} href={rowsHref("plan", period)} hint="На скільки проста сума блоків більша за реальний час у плані." />
        <Stat label="Вільні вікна" value={formatDuration(free.reduce((a, w) => a + partMinutes(w), 0))} href={rowsHref("free", period)}
          note={free.map((w) => `${formatTime(w.start)}–${formatTime(w.end)}`).join(", ") || undefined} hint="Проміжки від 30 хвилин між блоками в межах активного дня." />
        <Stat label="Ранковий план" value={snapshot.days ? (snapshot.rate.of ? `${snapshot.rate.part} з ${snapshot.rate.of}` : "ще триває") : "знімка немає"} {...(snapshot.days ? { href: rowsHref("morning", period) } : {})}
          note={snapshot.lateDays ? "Знімок зроблено із запізненням" : undefined} hint={`Скільки задач зі знімка плану о ${ds.settings.snapshotTime} зроблено того ж дня.`} />
      </Stats>

      <div className="grid gap-x-10 lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)]">
        <div className="lg:order-last">
          <Section title="Огляд дня" note="Час у рядку — те, що припадає на блок без накладань. Правки лишаються тут і в TickTick не потрапляють.">
            {/* key: інший день — інший стан списку */}
            <DayReview key={day} day={day} items={items} spheres={[...ds.spheres.values()].map(({ id, name }) => ({ id, name }))} canAdd={day <= today}
              extra={extra.map((a) => ({ id: a.id, title: a.title ?? "Без назви", minutes: a.minutes, removable: a.state === "unplanned", taskId: a.taskId, sphere: ds.spheres.get(a.sphereId ?? 0)?.name ?? "Без сфери" }))} />
          </Section>
        </div>
        <div>
          <Section title="Шкала дня">
            {parts.length ? <Timeline ds={ds} day={day} parts={parts} free={free} now={now} /> : <Empty>Блоків із годинами цього дня немає.</Empty>}
            {allDay.length > 0 && (
              <div className="mt-4"><h3 className="text-muted text-sm">На весь день</h3>
                <ul className="mt-1 space-y-1">{allDay.map((t) => <li key={t.id} className="flex items-center gap-2"><Swatch color={sphereColor(ds.spheres.get(t.sphereId ?? 0))} />{toRef(t).title}</li>)}</ul>
              </div>
            )}
          </Section>
          <Section title="Ранковий план проти результату">
            {snapshot.days === 0 ? <Empty>Для цього дня немає знімка: застосунок тоді не працював.</Empty> : (
              <>
                <ul className="space-y-1">
                  {OUTCOMES.map(([key, name]) => {
                    const n = snapshot.items.filter((i) => i.outcome === key).length;
                    return n > 0 && <li key={key} className="flex justify-between"><span className="text-muted">{name}</span><Num href={rowsHref("morning", period, { outcome: key })}>{n}</Num></li>;
                  })}
                  <li className="flex justify-between"><span className="text-muted">Додано протягом дня</span><Num href={rowsHref("added", period)}>{snapshot.added.length}</Num></li>
                </ul>
                {snapshot.rate.value !== null && <p className="text-muted mt-2 text-sm">Виконання ранкового плану: {formatPercent(snapshot.rate.value)}</p>}
              </>
            )}
          </Section>
        </div>
      </div>
    </>
  );
}
