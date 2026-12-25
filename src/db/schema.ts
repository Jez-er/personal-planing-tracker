import { sql } from "drizzle-orm";
import {
  bigint, boolean, date, doublePrecision, index, integer, jsonb, pgTable, primaryKey, serial, text, timestamp, uniqueIndex,
} from "drizzle-orm/pg-core";

const instant = (name: string) => timestamp(name, { withTimezone: true, mode: "date" });

/** Кожна відмінна версія кожного об'єкта TickTick: з неї можна перерахувати все без нових запитів. */
export const rawPayloads = pgTable("raw_payloads", {
  id: serial().primaryKey(),
  entity: text().notNull(),
  entityId: text("entity_id").notNull(),
  hash: text().notNull(),
  payload: jsonb().notNull(),
  firstSeenAt: instant("first_seen_at").notNull(),
  lastSeenAt: instant("last_seen_at").notNull(),
}, (t) => [uniqueIndex("raw_payloads_version").on(t.entity, t.entityId, t.hash)]);

export const projectGroups = pgTable("project_groups", {
  id: text().primaryKey(),
  name: text().notNull(),
  sortOrder: bigint("sort_order", { mode: "number" }),
  lastSeenAt: instant("last_seen_at").notNull(),
});

export const projects = pgTable("projects", {
  id: text().primaryKey(),
  name: text().notNull(),
  color: text(),
  closed: boolean().notNull(),
  groupId: text("group_id"),
  kind: text(),
  sortOrder: bigint("sort_order", { mode: "number" }),
  lastSeenAt: instant("last_seen_at").notNull(),
});

export const columns = pgTable("columns", {
  id: text().primaryKey(),
  projectId: text("project_id").notNull(),
  name: text().notNull(),
  sortOrder: bigint("sort_order", { mode: "number" }),
  lastSeenAt: instant("last_seen_at").notNull(),
});

export const tags = pgTable("tags", {
  name: text().primaryKey(),
  label: text(),
  parent: text(),
  color: text(),
  lastSeenAt: instant("last_seen_at").notNull(),
});

// Зовнішніх ключів на списки й задачі немає навмисно: API може віддати задачу
// раніше за її список або посилання на те, чого вже не існує.
export const tasks = pgTable("tasks", {
  id: text().primaryKey(),
  projectId: text("project_id").notNull(),
  parentId: text("parent_id"),
  columnId: text("column_id"),
  title: text().notNull(),
  content: text(),
  description: text(),
  kind: text(),
  status: integer().notNull(),
  priority: integer().notNull(),
  startDate: instant("start_date"),
  dueDate: instant("due_date"),
  isAllDay: boolean("is_all_day").notNull(),
  /** Календарний день події на весь день; для блоків із годинами порожній. */
  allDayDate: date("all_day_date"),
  timeZone: text("time_zone"),
  completedTime: instant("completed_time"),
  createdTime: instant("created_time"),
  /** api: віддав сервер; derived: обчислено з id, для повторюваних може бути неточним. */
  createdTimeSource: text("created_time_source", { enum: ["api", "derived"] }),
  modifiedTime: instant("modified_time"),
  repeatFlag: text("repeat_flag"),
  repeatFrom: text("repeat_from"),
  focusSummaries: jsonb("focus_summaries"),
  etag: text(),
  firstSeenAt: instant("first_seen_at").notNull(),
  lastSeenAt: instant("last_seen_at").notNull(),
  missingSince: instant("missing_since"),
}, (t) => [
  index("tasks_start").on(t.startDate),
  index("tasks_completed").on(t.completedTime),
  index("tasks_project").on(t.projectId),
]);

export const taskTags = pgTable("task_tags", {
  taskId: text("task_id").notNull().references(() => tasks.id, { onDelete: "cascade" }),
  tag: text().notNull(),
}, (t) => [primaryKey({ columns: [t.taskId, t.tag] })]);

export const checklistItems = pgTable("checklist_items", {
  taskId: text("task_id").notNull().references(() => tasks.id, { onDelete: "cascade" }),
  id: text().notNull(),
  title: text().notNull(),
  status: integer().notNull(),
  startDate: instant("start_date"),
  completedTime: instant("completed_time"),
  sortOrder: bigint("sort_order", { mode: "number" }),
}, (t) => [primaryKey({ columns: [t.taskId, t.id] })]);

export const taskChanges = pgTable("task_changes", {
  id: serial().primaryKey(),
  taskId: text("task_id").notNull().references(() => tasks.id, { onDelete: "cascade" }),
  field: text().notNull(),
  oldValue: text("old_value"),
  newValue: text("new_value"),
  /** Задача повторювана: зміна дати може бути наступним повторенням, а не перенесенням. */
  recurring: boolean().notNull(),
  noticedAt: instant("noticed_at").notNull(),
}, (t) => [index("task_changes_task").on(t.taskId, t.noticedAt)]);

export const focusSessions = pgTable("focus_sessions", {
  id: text().primaryKey(),
  type: integer().notNull(),
  taskId: text("task_id"),
  startTime: instant("start_time").notNull(),
  endTime: instant("end_time").notNull(),
  /** Як віддає API: одиниця `duration` в документації не вказана. */
  duration: bigint({ mode: "number" }),
  pauseDuration: integer("pause_duration"),
  note: text(),
  relatedTasks: jsonb("related_tasks"),
  lastSeenAt: instant("last_seen_at").notNull(),
});

export const habits = pgTable("habits", {
  id: text().primaryKey(),
  name: text().notNull(),
  status: integer(),
  goal: doublePrecision(),
  unit: text(),
  repeatRule: text("repeat_rule"),
  sectionName: text("section_name"),
  archivedTime: instant("archived_time"),
  lastSeenAt: instant("last_seen_at").notNull(),
});

export const habitCheckins = pgTable("habit_checkins", {
  habitId: text("habit_id").notNull(),
  day: date().notNull(),
  value: doublePrecision(),
  goal: doublePrecision(),
  status: integer(),
  lastSeenAt: instant("last_seen_at").notNull(),
}, (t) => [primaryKey({ columns: [t.habitId, t.day] })]);

export const dayPlanSnapshots = pgTable("day_plan_snapshots", {
  day: date().primaryKey(),
  takenAt: instant("taken_at").notNull(),
  late: boolean().notNull(),
});

export const dayPlanItems = pgTable("day_plan_items", {
  day: date().notNull().references(() => dayPlanSnapshots.day, { onDelete: "cascade" }),
  taskId: text("task_id").notNull(),
  title: text().notNull(),
  projectId: text("project_id").notNull(),
  status: integer().notNull(),
  startDate: instant("start_date"),
  dueDate: instant("due_date"),
  isAllDay: boolean("is_all_day").notNull(),
}, (t) => [primaryKey({ columns: [t.day, t.taskId] })]);

export const settings = pgTable("settings", {
  key: text().primaryKey(),
  value: jsonb().notNull(),
});

export const syncRuns = pgTable("sync_runs", {
  id: serial().primaryKey(),
  kind: text({ enum: ["full", "partial"] }).notNull(),
  trigger: text({ enum: ["schedule", "manual"] }).notNull(),
  status: text({ enum: ["queued", "running", "success", "failed"] }).notNull(),
  requestedAt: instant("requested_at").notNull(),
  startedAt: instant("started_at"),
  finishedAt: instant("finished_at"),
  error: text(),
  warnings: jsonb().$type<string[]>().notNull().default([]),
  stats: jsonb().$type<SyncStats>(),
}, (t) => [
  // Не більше одного запуску в черзі й одного в роботі.
  uniqueIndex("sync_runs_single_queued").on(t.status).where(sql`${t.status} = 'queued'`),
  uniqueIndex("sync_runs_single_running").on(t.status).where(sql`${t.status} = 'running'`),
]);

export interface SyncStats {
  requests: number;
  tasks: number;
  newTasks: number;
  changes: number;
  markedMissing: number;
  diagnostics?: Diagnostics;
}

/** Лише агрегати, без назв: цей звіт можна комусь показати. */
export interface Diagnostics {
  timeZone: string | null;
  /** Масив, а не об'єкт: jsonb не зберігає порядок ключів. */
  entities: Array<[name: string, count: number]>;
  fields: Array<{ name: string; types: string[]; filled: number; documented: boolean }>;
  created: { withCreated: number; withModified: number; plain: [match: number, of: number]; recurring: [match: number, of: number] };
  /** Скільки задач видно лише з явними projectIds. */
  onlyWithProjectIds: { closed: number; inbox: number };
  /** Той самий id прийшов у різних станах з різних запитів. */
  conflictingIds: number;
  oldest: Record<"startDate" | "completedTime" | "createdTime", string | null>;
}

export type TaskRow = typeof tasks.$inferSelect;
export type SyncRun = typeof syncRuns.$inferSelect;
