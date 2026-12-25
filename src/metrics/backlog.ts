import { addDays, dayBounds, kyivDay, weekStart } from "../time/kyiv.ts";
import { countedTasks, groupBy, median, reliableMedian, type Dataset, type Range, type Task } from "./model.ts";
import { dayDiff, isOverdue } from "./planning.ts";

export function backlog(ds: Dataset, now: number) {
  const today = kyivDay(new Date(now));
  const open = countedTasks(ds).filter((t) => t.status === 0);
  const age = (t: Task) => (t.created === null ? null : dayDiff(kyivDay(new Date(t.created)), today));
  const summarize = (tasks: Task[]) => ({
    tasks,
    noDate: tasks.filter((t) => t.start === null),
    overdue: tasks.filter((t) => isOverdue(t, now)),
    medianAge: median(tasks.flatMap((t) => age(t) ?? [])),
  });
  return {
    ...summarize(open),
    age,
    byList: [...groupBy(open, (t) => t.projectId)]
      .map(([projectId, tasks]) => ({ projectId, name: tasks[0]!.projectName, ...summarize(tasks) }))
      .sort((a, b) => b.tasks.length - a.tasks.length),
    // Повторювані задачі «старі» за визначенням, забутими їх вважати не можна.
    oldest: open.filter((t) => age(t) !== null && !t.recurring).sort((a, b) => a.created! - b.created!).slice(0, 15),
  };
}

export const createdIn = (ds: Dataset, range: Range) => countedTasks(ds).filter((t) => within(t.created, range));
/** За днем відмітки: для потоку задач за тиждень цієї точності досить. */
export const completedIn = (ds: Dataset, range: Range) => countedTasks(ds).filter((t) => t.status === 2 && within(t.completed, range));

function within(at: number | null, range: Range): boolean {
  return at !== null && at >= dayBounds(range.from).start.getTime() && at < dayBounds(range.to).start.getTime();
}

/** Створено проти завершено за останні тижні, від старішого до поточного. */
export function weeklyFlow(ds: Dataset, now: number, weeks = 12) {
  const current = weekStart(kyivDay(new Date(now)));
  return Array.from({ length: weeks }, (_, i) => {
    const from = addDays(current, (i - weeks + 1) * 7);
    const range = { from, to: addDays(from, 7) };
    return { week: from, created: createdIn(ds, range).length, completed: completedIn(ds, range).length };
  });
}

/** Днів від створення до відмітки про завершення. */
export function lifetime(ds: Dataset, range: Range) {
  const rows = completedIn(ds, range).flatMap((task) =>
    task.created === null || task.recurring ? [] : [{ task, days: Math.max(0, dayDiff(kyivDay(new Date(task.created)), kyivDay(new Date(task.completed!)))) }]);
  return { rows, median: reliableMedian(rows.map((r) => r.days)) };
}

/** Відкриті задачі з підзадачами або чеклістом. */
export function progress(ds: Dataset) {
  const tasks = countedTasks(ds);
  const children = groupBy(tasks.filter((t) => t.parentId !== null), (t) => t.parentId);
  return tasks.flatMap((task) => {
    if (task.status !== 0) return [];
    const kids = (children.get(task.id) ?? []).filter((c) => c.status !== -1);
    const total = kids.length + task.checklist.total;
    return total ? [{ task, done: kids.filter((c) => c.status === 2).length + task.checklist.done, total }] : [];
  }).sort((a, b) => b.done / b.total - a.done / a.total || b.total - a.total);
}
