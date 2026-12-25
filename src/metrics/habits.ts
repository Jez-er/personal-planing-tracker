import { addDays, kyivDay } from "../time/kyiv.ts";
import { focusMinutes } from "./facts.ts";
import { sum, type Dataset, type Range } from "./model.ts";
import { daysOf, isBlock } from "./blocks.ts";

export interface Habit {
  id: string;
  name: string;
  archived: boolean;
  /** Правило повторення TickTick (RRULE). */
  rule: string | null;
  /** Дні, коли ціль звички досягнуто. */
  done: Set<string>;
  firstDay: string | null;
}

const WEEKDAYS = ["MO", "TU", "WE", "TH", "FR", "SA", "SU"];

/** Чи очікується звичка цього дня. Для правил без днів тижня («3 рази на тиждень») відповіді немає. */
function expects(rule: string | null, day: string): boolean | null {
  if (!rule || /FREQ=DAILY(?!.*INTERVAL=(?!1(?:;|$)))/.test(rule)) return true;
  const days = /FREQ=WEEKLY.*BYDAY=([A-Z,]+)/.exec(rule)?.[1]?.split(",");
  return days ? days.includes(WEEKDAYS[(new Date(`${day}T00:00:00Z`).getUTCDay() + 6) % 7]!) : null;
}

export function habitStats(habit: Habit, range: Range, today: string) {
  const from = habit.firstDay && habit.firstDay > range.from ? habit.firstDay : range.from;
  const days = habit.firstDay ? daysOf({ from, to: range.to > today ? addDays(today, 1) : range.to }) : [];
  const done = days.filter((d) => habit.done.has(d)).length;
  const known = expects(habit.rule, today) !== null;
  const expected = days.filter((d) => expects(habit.rule, d)).length;
  // Сьогодні ще можна встигнути, тож пропуск сьогодні серію не перериває.
  let streak = 0;
  for (let day = habit.done.has(today) ? today : addDays(today, -1); known && habit.firstDay && day >= habit.firstDay; day = addDays(day, -1)) {
    if (habit.done.has(day)) streak++;
    else if (expects(habit.rule, day)) break;
  }
  return { done, expected: known ? expected : null, share: known && expected > 0 ? Math.min(1, done / expected) : null, streak: known ? streak : null };
}

export function focusStats(ds: Dataset, range: Range, now: number) {
  const rows = [...focusMinutes(ds.focus, now).values()].filter((r) => r.day >= range.from && r.day < range.to);
  const sessions = ds.focus.filter((f) => f.end <= now && kyivDay(new Date(f.start)) >= range.from && kyivDay(new Date(f.start)) < range.to);
  const minutes = sum(rows.map((r) => r.minutes));
  const tasks = new Set(rows.map((r) => r.taskId));
  const planned = sum(ds.tasks.filter((t) => tasks.has(t.id) && isBlock(t)).map((t) => (t.due! - t.start!) / 60_000));
  return { minutes, sessions: sessions.length, average: sessions.length ? minutes / sessions.length : null, planned };
}
