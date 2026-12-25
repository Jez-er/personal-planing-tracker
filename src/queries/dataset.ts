import { asc, eq, min } from "drizzle-orm";
import type { Db } from "../db/client.ts";
import * as s from "../db/schema.ts";
import type { Goal } from "../metrics/goals.ts";
import type { Habit } from "../metrics/habits.ts";
import { groupBy, type Dataset, type FocusSession, type Task } from "../metrics/model.ts";
import { readSettings } from "../settings.ts";
import { createMatcher } from "../spheres/match.ts";
import { kyivDay } from "../time/kyiv.ts";

const ms = (at: Date | null) => at?.getTime() ?? null;

/**
 * Завантажує все потрібне для метрик. Сфера визначається тут, за чинними правилами,
 * тому зміна правила одразу діє на всю історію.
 */
export async function loadDataset(db: Db): Promise<Dataset> {
  const [tasks, tags, items, projects, columns, spheres, rules, assignments, actuals, focus, snapshots, planItems, changes, journal, runs, settings] =
    await Promise.all([
      db.select({
        id: s.tasks.id, title: s.tasks.title, content: s.tasks.content, projectId: s.tasks.projectId, columnId: s.tasks.columnId, status: s.tasks.status,
        kind: s.tasks.kind, startDate: s.tasks.startDate, dueDate: s.tasks.dueDate, isAllDay: s.tasks.isAllDay, allDayDate: s.tasks.allDayDate,
        completedTime: s.tasks.completedTime, createdTime: s.tasks.createdTime, repeatFlag: s.tasks.repeatFlag, parentId: s.tasks.parentId, missingSince: s.tasks.missingSince,
      }).from(s.tasks),
      db.select().from(s.taskTags),
      db.select({ taskId: s.checklistItems.taskId, status: s.checklistItems.status }).from(s.checklistItems),
      db.select().from(s.projects),
      db.select().from(s.columns),
      db.select().from(s.spheres).orderBy(asc(s.spheres.position)),
      db.select().from(s.sphereRules),
      db.select().from(s.sphereAssignments),
      db.select().from(s.blockActuals).orderBy(asc(s.blockActuals.id)),
      db.select().from(s.focusSessions),
      db.select().from(s.dayPlanSnapshots).orderBy(asc(s.dayPlanSnapshots.day)),
      db.select().from(s.dayPlanItems),
      db.select().from(s.taskChanges).where(eq(s.taskChanges.field, "startDate")),
      db.select({ since: min(s.tasks.firstSeenAt) }).from(s.tasks),
      db.select({ since: min(s.syncRuns.finishedAt) }).from(s.syncRuns).where(eq(s.syncRuns.status, "success")),
      readSettings(db),
    ]);

  const projectNames = new Map(projects.map((p) => [p.id, p.name]));
  const columnNames = new Map(columns.map((c) => [c.id, c.name]));
  const tagsByTask = groupBy(tags, (t) => t.taskId);
  const itemsByTask = groupBy(items, (i) => i.taskId);
  const manual = new Map(assignments.map((a) => [a.taskId, a.sphereId]));
  const match = createMatcher(rules);

  const list = tasks.map((t): Task => {
    const checklist = itemsByTask.get(t.id) ?? [];
    const base = {
      title: t.title,
      tags: (tagsByTask.get(t.id) ?? []).map((x) => x.tag),
      columnName: t.columnId ? (columnNames.get(t.columnId) ?? null) : null,
      projectName: projectNames.get(t.projectId) ?? (t.projectId.startsWith("inbox") ? "Inbox" : "Невідомий список"),
    };
    return {
      ...base, id: t.id, content: t.content, projectId: t.projectId, status: t.status, kind: t.kind, start: ms(t.startDate), due: ms(t.dueDate),
      isAllDay: t.isAllDay, allDayDate: t.allDayDate, completed: ms(t.completedTime), created: ms(t.createdTime), recurring: t.repeatFlag !== null,
      parentId: t.parentId, checklist: { done: checklist.filter((i) => i.status !== 0).length, total: checklist.length }, missing: t.missingSince !== null,
      sphereId: manual.get(t.id) ?? match(base)?.sphereId ?? null,
    };
  });

  const itemsByDay = groupBy(planItems, (i) => i.day);
  const journalStart = runs[0]?.since ?? journal[0]?.since ?? null;
  return {
    tasks: list,
    byId: new Map(list.map((t) => [t.id, t])),
    spheres: new Map(spheres.map((x) => [x.id, x])),
    actuals,
    focus: focus.map((f): FocusSession => ({
      id: f.id, type: f.type, taskId: f.taskId, start: f.startTime.getTime(), end: f.endTime.getTime(), pauseSeconds: f.pauseDuration ?? 0, segments: focusSegments(f.relatedTasks),
    })),
    snapshots: snapshots.map((x) => ({
      day: x.day, late: x.late,
      items: (itemsByDay.get(x.day) ?? []).map((i) => ({ taskId: i.taskId, title: i.title, projectId: i.projectId, status: i.status, start: ms(i.startDate), isAllDay: i.isAllDay })),
    })),
    moves: changes.map((c) => ({
      taskId: c.taskId, from: c.oldValue ? Date.parse(c.oldValue) : null, to: c.newValue ? Date.parse(c.newValue) : null, recurring: c.recurring, noticedAt: c.noticedAt.getTime(),
    })),
    settings,
    journalSince: journalStart ? kyivDay(journalStart) : null,
  };
}

/** Розбивка сесії за задачами, якщо вона повна; інакше сесія цілком належить своїй задачі. */
function focusSegments(related: unknown): FocusSession["segments"] {
  const rows = Array.isArray(related) ? (related as Array<Record<string, unknown>>) : [];
  const segments = rows.map((r) => ({
    taskId: typeof r.taskId === "string" ? r.taskId : "",
    start: Date.parse(String(r.startTime).replace(/([+-]\d\d)(\d\d)$/, "$1:$2")),
    end: Date.parse(String(r.endTime).replace(/([+-]\d\d)(\d\d)$/, "$1:$2")),
  }));
  return segments.every((x) => x.taskId && x.end > x.start) ? segments : [];
}

export async function loadGoals(db: Db): Promise<Goal[]> {
  const versions = groupBy(await db.select().from(s.goalVersions), (v) => v.goalId);
  return (await db.select().from(s.goals).orderBy(asc(s.goals.id))).map((g) => ({ ...g, versions: versions.get(g.id) ?? [] }));
}

export async function loadHabits(db: Db): Promise<Habit[]> {
  const checkins = groupBy(await db.select().from(s.habitCheckins).orderBy(asc(s.habitCheckins.day)), (c) => c.habitId);
  return (await db.select().from(s.habits)).map((h) => {
    const rows = checkins.get(h.id) ?? [];
    const done = rows.filter((c) => (c.value ?? 0) > 0 && (c.value ?? 0) >= (c.goal ?? h.goal ?? 1));
    return { id: h.id, name: h.name, archived: h.archivedTime !== null, rule: h.repeatRule, done: new Set(done.map((c) => c.day)), firstDay: rows[0]?.day ?? null };
  });
}
