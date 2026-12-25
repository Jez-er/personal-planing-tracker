import { formatDayShort, formatDecimal, formatDuration, plural, pluralDays } from "../format.ts";
import { dayBounds, kyivDay } from "../time/kyiv.ts";
import { backlog, completedIn, createdIn, lifetime, progress } from "./backlog.ts";
import { blockMinutes, partMinutes, planOf } from "./blocks.ts";
import { factsOf, keysOf, planEntries, type Entry } from "./facts.ts";
import { countedTasks, toRef, type Dataset, type Range, type Ref, type Task } from "./model.ts";
import {
  completion, dayLoads, estimateRatio, freeWindows, horizon, hourCells, marking, morning, moves, scheduledDay, structure, textEstimates,
} from "./planning.ts";

/** Набори рядків, на які ведуть числа в інтерфейсі. Беруться з тих самих функцій, що й самі числа. */
export const SETS = {
  plan: "Заплановані блоки",
  fact: "Фактичний час",
  confirmed: "Підтверджений час",
  measured: "Виміряний час",
  assumed: "Припущення за планом",
  settled: "Завершені, скасовані та прострочені",
  done: "Завершені",
  cancelled: "Скасовані",
  overdue: "Прострочені",
  morning: "Ранковий план",
  added: "Додано протягом дня",
  estimate: "Блоки з відомим фактом",
  textEstimate: "Оцінка в тексті проти блоку",
  moved: "Перенесені задачі",
  horizon: "Від створення до блоку",
  overload: "Блоки перевантажених днів",
  long: "Блоки від 60 хвилин",
  short: "Блоки до 30 хвилин",
  free: "Блоки днів із вільними вікнами",
  marking: "Затримка відмітки",
  created: "Створені задачі",
  completed: "Відмічені завершеними",
  lifetime: "Час життя задачі",
  open: "Відкриті задачі",
  noDate: "Відкриті без дати",
  late: "Відкриті прострочені",
  progress: "Батьківські задачі та чеклісти",
  unassigned: "Без сфери",
} as const;

export type SetName = keyof typeof SETS;

export interface Filter {
  sphere?: string | undefined;
  list?: string | undefined;
  tag?: string | undefined;
  task?: string | undefined;
  day?: string | undefined;
  weekday?: string | undefined;
  hour?: string | undefined;
  outcome?: string | undefined;
}

const OUTCOMES: Record<string, string> = { done: "зроблено", moved: "перенесено", cancelled: "скасовано", overdue: "прострочено", pending: "попереду" };
const STATUS: Record<number, string> = { [-1]: "скасовано", 0: "відкрита", 2: "завершено" };
const SOURCE: Record<Entry["source"], string> = { confirmed: "підтверджено", measured: "виміряно", assumed: "припущення", planned: "" };

export function rowsFor(ds: Dataset, set: SetName, range: Range, filter: Filter, now: number): Ref[] {
  const scope = filter.day ? { from: filter.day, to: kyivDay(new Date(dayBounds(filter.day).end)) } : range;
  return collect(ds, set, scope, filter, now).filter((ref) => matches(ds, ref, filter));
}

function collect(ds: Dataset, set: SetName, range: Range, filter: Filter, now: number): Ref[] {
  const task = (t: Task, note?: string): Ref => toRef(t, { day: scheduledDay(t) ?? undefined, minutes: blockMinutes(t) || undefined, note });
  const entry = (e: Entry): Ref => ({ taskId: e.taskId, title: e.title, sphereId: e.sphereId, day: e.day, minutes: e.minutes, note: SOURCE[e.source] });
  const facts = () => factsOf(ds, range, now);

  switch (set) {
    case "plan": {
      const plan = planOf(ds, range);
      if (filter.weekday === undefined) return planEntries(plan).map((e) => ({ ...entry(e), note: STATUS[ds.byId.get(e.taskId!)!.status] }));
      return plan.segments.flatMap((s) => {
        const minutes = hourCells(s).filter((c) => String(c.weekday) === filter.weekday && String(c.hour) === filter.hour).reduce((a, c) => a + c.minutes, 0);
        return minutes ? [toRef(s.part.task, { day: s.part.day, minutes })] : [];
      });
    }
    case "fact": return facts().map(entry);
    case "confirmed": case "measured": case "assumed": return facts().filter((e) => e.source === set).map(entry);
    case "settled": {
      const c = completion(ds, range, now);
      return [...c.done.map((t) => task(t, "завершено")), ...c.cancelled.map((t) => task(t, "скасовано")), ...c.overdue.map((t) => task(t, "прострочено"))];
    }
    case "done": case "cancelled": case "overdue": return completion(ds, range, now)[set].map((t) => task(t));
    case "morning": return morning(ds, range, now).items
      .filter((i) => !filter.outcome || i.outcome === filter.outcome).map((i) => ({ ...i, note: OUTCOMES[i.outcome] }));
    case "added": return morning(ds, range, now).added;
    case "estimate": return estimateRatio(facts()).rows.map((e) => ({ ...entry(e), note: `план ${formatDuration(e.planned!)}` }));
    case "textEstimate": return textEstimates(ds, range).rows.map((r) => task(r.task, `у тексті ${formatDuration(r.estimate)}`));
    case "moved": return moves(ds, range).byTask.map((m) => task(m.task, `перенесено ${plural(m.count, "раз", "рази", "разів")}`));
    case "horizon": return horizon(ds, range).rows.map((r) => task(r.task, r.days ? `за ${pluralDays(r.days)}` : "того ж дня"));
    case "overload": {
      const plan = planOf(ds, range);
      const days = new Set(dayLoads(ds, plan, range).filter((d) => d.overloaded).map((d) => d.day));
      return planEntries(plan).filter((e) => days.has(e.day)).map(entry);
    }
    case "long": case "short": return structure(ds, planOf(ds, range), range)[set]
      .map((p) => toRef(p.task, { day: p.day, minutes: p.own, note: `блок ${formatDuration(p.blockMinutes)}` }));
    case "free": {
      const plan = planOf(ds, range);
      const cache = new Map<string, number>();
      const free = (day: string) => {
        if (!cache.has(day)) cache.set(day, freeWindows(ds, plan, day).reduce((a, w) => a + partMinutes(w), 0));
        return cache.get(day)!;
      };
      return planEntries(plan).filter((e) => free(e.day) > 0).map((e) => ({ ...entry(e), note: `вільно того дня ${formatDuration(free(e.day))}` }));
    }
    case "marking": return marking(ds, range).rows.map((r) => task(r.task, r.delay < 0 ? `на ${formatDuration(-r.delay)} раніше кінця` : `через ${formatDuration(r.delay)} після кінця`));
    case "created": return createdIn(ds, range).map((t) => task(t, `створено ${formatDayShort(kyivDay(new Date(t.created!)))}`));
    case "completed": return completedIn(ds, range).map((t) => task(t, `відмічено ${formatDayShort(kyivDay(new Date(t.completed!)))}`));
    case "lifetime": return lifetime(ds, range).rows.map((r) => task(r.task, pluralDays(r.days)));
    case "open": case "noDate": case "late": {
      const b = backlog(ds, now);
      const tasks = set === "open" ? b.tasks : set === "noDate" ? b.noDate : b.overdue;
      return tasks.map((t) => {
        const age = b.age(t);
        return task(t, age === null ? "вік невідомий" : `вік ${pluralDays(age)}`);
      });
    }
    case "progress": return progress(ds).map((p) => task(p.task, `${formatDecimal(p.done)} з ${formatDecimal(p.total)}`));
    case "unassigned": return countedTasks(ds).filter((t) => t.sphereId === null).map((t) => task(t));
  }
}

function matches(ds: Dataset, ref: Ref, f: Filter): boolean {
  if (f.task && ref.taskId !== f.task) return false;
  if (f.sphere && String(ref.sphereId ?? "none") !== f.sphere) return false;
  const task = ref.taskId ? ds.byId.get(ref.taskId) : undefined;
  const has = (dimension: "list" | "tag", key: string) =>
    keysOf(ds, dimension, { sphereId: ref.sphereId, projectId: task?.projectId ?? null, projectName: task?.projectName ?? null, tags: task?.tags ?? [] }).some(([k]) => k === key);
  return (!f.list || has("list", f.list)) && (!f.tag || has("tag", f.tag));
}
