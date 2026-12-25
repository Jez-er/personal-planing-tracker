import type { z } from "zod";
import { ApiError, type TickTickClient } from "../ticktick/client.ts";
import {
  columnSchema, focusSchema, groupSchema, habitCheckinSchema, habitSchema, habitSectionSchema, preferenceSchema, projectSchema,
  tagSchema, taskSchema, type ParsedTask,
} from "../ticktick/schemas.ts";
import { fetchTasks, formatApiDate, type RawTask, type TaskQuery } from "../ticktick/windowed.ts";

const DAY = 86_400_000;
const HISTORY_START = new Date("2025-01-01T00:00:00Z");
const DISTANT_PAST = new Date("2010-01-01T00:00:00Z");
const DISTANT_FUTURE = new Date("2100-01-01T00:00:00Z");
const ALL_STATUSES = [0, 2, -1];

export type SyncKind = "full" | "partial";
type Window = readonly [from: Date, to: Date];

export interface RawRecord {
  entity: string;
  entityId: string;
  payload: unknown;
}

export interface CollectedTask {
  raw: RawTask;
  parsed: ParsedTask;
}

export interface Collected {
  timeZone: string | null;
  projects: z.output<typeof projectSchema>[];
  groups: z.output<typeof groupSchema>[];
  columns: z.output<typeof columnSchema>[];
  tags: z.output<typeof tagSchema>[];
  tasks: Map<string, CollectedTask>;
  focus: z.output<typeof focusSchema>[];
  habits: z.output<typeof habitSchema>[];
  habitSections: z.output<typeof habitSectionSchema>[];
  habitCheckins: z.output<typeof habitCheckinSchema>[];
  raw: RawRecord[];
  warnings: string[];
  /** Списки, відкриті задачі яких отримати не вдалося: їх не можна вважати зниклими. */
  unverifiedProjects: Set<string>;
  inboxVerified: boolean;
  /** Були рядки, які не вдалося розібрати, тож висновок «задача зникла» ненадійний. */
  hasInvalidTasks: boolean;
  conflictingIds: Set<string>;
  onlyWithProjectIds: { closed: number; inbox: number };
}

/** Забирає все з API в пам'ять. База змінюється лише після того, як усе отримано. */
export async function collect(client: Pick<TickTickClient, "request">, kind: SyncKind, now: Date): Promise<Collected> {
  const out: Collected = {
    timeZone: null, projects: [], groups: [], columns: [], tags: [], tasks: new Map(), focus: [], habits: [],
    habitSections: [], habitCheckins: [], raw: [], warnings: [], unverifiedProjects: new Set(), inboxVerified: true,
    hasInvalidTasks: false, conflictingIds: new Set(), onlyWithProjectIds: { closed: 0, inbox: 0 },
  };
  const get = (path: string, query: Record<string, string | number> = {}) => client.request("GET", `/open/v1${path}`, { query });

  function parse<S extends z.ZodType>(entity: string, schema: S, value: unknown, key: (row: z.output<S>) => string): z.output<S>[] {
    const rows: z.output<S>[] = [];
    let invalid = 0;
    for (const payload of Array.isArray(value) ? value : []) {
      const result = schema.safeParse(payload);
      if (!result.success) {
        invalid++;
        continue;
      }
      rows.push(result.data);
      out.raw.push({ entity, entityId: key(result.data), payload });
    }
    if (invalid) out.warnings.push(`${entity}: ${invalid} записів у неочікуваному форматі пропущено`);
    return rows;
  }

  /** Запит, без якого решта синхронізації має сенс. Помилка токена чи ліміту зупиняє все. */
  async function optional<T>(label: string, run: () => Promise<T>): Promise<T | null> {
    try {
      return await run();
    } catch (error) {
      if (!(error instanceof ApiError) || error.status === 401 || error.status === 429) throw error;
      out.warnings.push(`${label}: HTTP ${error.status}`);
      return null;
    }
  }

  function addTasks(rows: RawTask[]): void {
    let invalid = 0;
    for (const raw of rows) {
      const result = taskSchema.safeParse(raw);
      if (!result.success) {
        invalid++;
        continue;
      }
      const next: CollectedTask = { raw, parsed: result.data };
      const previous = out.tasks.get(next.parsed.id);
      if (previous) {
        if (state(previous) !== state(next)) out.conflictingIds.add(next.parsed.id);
        // Залишаємо новіший стан; якщо час зміни невідомий, вірю пізнішому запиту.
        const older = (previous.parsed.modifiedTime?.getTime() ?? 0) > (next.parsed.modifiedTime?.getTime() ?? Infinity);
        const winner = older ? previous : next;
        winner.parsed.createdTime ??= (older ? next : previous).parsed.createdTime;
        out.tasks.set(winner.parsed.id, winner);
      } else {
        out.tasks.set(next.parsed.id, next);
      }
    }
    if (invalid) {
      out.hasInvalidTasks = true;
      out.warnings.push(`Задачі: ${invalid} записів у неочікуваному форматі пропущено`);
    }
  }

  const preference = preferenceSchema.safeParse(await client.request("POST", "/open/v1/preference"));
  out.timeZone = preference.success ? preference.data.timeZone : null;
  out.projects = parse("project", projectSchema, await get("/project"), (p) => p.id);
  out.groups = parse("project_group", groupSchema, await get("/project/group"), (g) => g.id);
  out.tags = parse("tag", tagSchema, await get("/tag"), (t) => t.name);

  const projectIds = out.projects.map((p) => p.id);
  const closedIds = out.projects.filter((p) => p.closed).map((p) => p.id);
  const scope = [...projectIds, "inbox"];
  const windows = taskWindows(kind, now);
  const tasks = (query: TaskQuery) => fetchTasks(client, query, scope);

  for (const [from, to] of windows.completed) addTasks(await tasks({ path: "/open/v1/task/completed", from, to }));
  for (const [from, to] of windows.scheduled) {
    addTasks(await tasks({ path: "/open/v1/task/filter", from, to, status: ALL_STATUSES }));
  }

  // Документація не обіцяє, що без projectIds прийдуть задачі архівованих списків та Inbox, тому питаємо окремо.
  for (const [name, ids] of [["closed", closedIds], ["inbox", ["inbox"]]] as const) {
    if (ids.length === 0) continue;
    const before = out.tasks.size;
    for (const [path, list, extra] of [
      ["/open/v1/task/completed", windows.completed, {}],
      ["/open/v1/task/filter", windows.scheduled, { status: ALL_STATUSES }],
    ] as const) {
      const [from, to] = [list[0]![0], list.at(-1)![1]];
      const rows = await optional(`${path} (${name})`, () => tasks({ path, from, to, projectIds: [...ids], ...extra }));
      addTasks(rows ?? []);
    }
    out.onlyWithProjectIds[name] = out.tasks.size - before;
  }

  // Єдиний спосіб побачити відкриті задачі без дати. Іде останнім, бо це найсвіжіший стан.
  for (const id of scope) {
    const isInbox = id === "inbox";
    const label = isInbox ? "Inbox" : `Список ${projectIds.indexOf(id) + 1}`;
    const data = (await optional(label, () => get(`/project/${id}/data`))) as { tasks?: RawTask[] } | null;
    if (data) addTasks(data.tasks ?? []);
    else if (isInbox) out.inboxVerified = false;
    else out.unverifiedProjects.add(id);
    if (!isInbox) {
      const columns = await optional(`${label}, колонки`, () => get(`/project/${id}/column`));
      out.columns.push(...parse("column", columnSchema, columns, (c) => c.id));
    }
  }
  for (const { raw } of out.tasks.values()) out.raw.push({ entity: "task", entityId: raw.id, payload: raw });

  const historyFrom = kind === "full" ? HISTORY_START : new Date(now.getTime() - 45 * DAY);
  await optional("Фокус", async () => {
    for (const type of [0, 1]) {
      for (const [from, to] of focusWindows(historyFrom, now)) {
        const rows = await get("/focus", { from: seconds(from), to: seconds(to), type });
        out.focus.push(...parse("focus", focusSchema, rows, (f) => f.id));
      }
    }
  });
  await optional("Звички", async () => {
    out.habits = parse("habit", habitSchema, await get("/habit"), (h) => h.id);
    if (out.habits.length === 0) return;
    out.habitSections = parse("habit_section", habitSectionSchema, await get("/habit/sections"), (s) => s.id);
    const habitIds = out.habits.map((h) => h.id).join(",");
    for (let year = historyFrom.getUTCFullYear(); year <= now.getUTCFullYear(); year++) {
      const rows = await get("/habit/checkins", { habitIds, from: year * 10_000 + 101, to: year * 10_000 + 1231 });
      out.habitCheckins.push(...parse("habit_checkin", habitCheckinSchema, rows, (c) => `${c.habitId}:${year}`));
    }
  });
  return out;
}

const state = ({ parsed }: CollectedTask) => `${parsed.status}|${parsed.startDate?.getTime() ?? ""}|${parsed.projectId}`;
const seconds = (date: Date) => formatApiDate(date).replace(/\.\d+/, "");

/** Повна звірка покриває всю вісь часу без прогалин, часткова — лише ковзне вікно. */
export function taskWindows(kind: SyncKind, now: Date): { completed: Window[]; scheduled: Window[] } {
  const shift = (days: number) => new Date(now.getTime() + days * DAY);
  if (kind === "partial") {
    return { completed: [[shift(-45), shift(1)]], scheduled: [[shift(-45), shift(60)]] };
  }
  const past: Window = [DISTANT_PAST, HISTORY_START];
  const horizon = shift(365);
  return {
    completed: [past, ...months(HISTORY_START, shift(1))],
    scheduled: [past, ...months(HISTORY_START, horizon), [horizon, DISTANT_FUTURE]],
  };
}

/** Якщо період довший за 30 днів, сервер мовчки обрізає його початок. */
export function focusWindows(from: Date, to: Date): Window[] {
  const out: Window[] = [];
  for (let start = from.getTime(); start < to.getTime(); start += 30 * DAY) {
    out.push([new Date(start), new Date(Math.min(start + 30 * DAY, to.getTime()))]);
  }
  return out;
}

function months(from: Date, to: Date): Window[] {
  const out: Window[] = [];
  for (let start = from; start < to; ) {
    const next = new Date(Date.UTC(start.getUTCFullYear(), start.getUTCMonth() + 1, 1));
    out.push([start, next < to ? next : to]);
    start = next;
  }
  return out;
}
