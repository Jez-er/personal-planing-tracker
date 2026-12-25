import type { TickTickClient } from "./client.ts";
import { fetchTasks, formatApiDate, type RawTask } from "./windowed.ts";

/** Поля з розділу Definitions офіційної документації (перевірено 25.12.2026). */
const DOCUMENTED_TASK_FIELDS = new Set(
  ("id projectId title isAllDay completedTime content desc dueDate items priority reminders tags repeatFlag " +
    "repeatFrom sortOrder startDate status assigneeUsername timeZone kind parentId focusSummaries").split(" "),
);
const DAY = 86_400_000;
const HISTORY_START = new Date("2025-01-01T00:00:00Z");
const EPOCH = new Date("2010-01-01T00:00:00Z");

// Тиждень 14–20.12.2026 за Києвом (UTC+2).
const CONTROL_FROM = Date.parse("2026-12-13T22:00:00Z");
const CONTROL_TO = Date.parse("2026-12-20T22:00:00Z");

type Row = Record<string, unknown>;

export interface ProbeResult {
  /** Лише агрегати: без назв задач, списків і тегів. Можна комітити. */
  report: string;
  /** Розріз контрольного тижня з назвами списків: тільки для екрана. */
  control: Array<{ list: string; blocks: number; minutes: number }>;
  /** Сирі відповіді: тільки для локальної папки data/. */
  raw: Record<string, unknown>;
}

export async function runProbe(
  client: TickTickClient,
  now: Date,
  log: (line: string) => void = () => {},
): Promise<ProbeResult> {
  const raw: Record<string, unknown> = {};
  const failures: string[] = [];

  async function attempt<T>(name: string, run: () => Promise<T>): Promise<T | null> {
    log(name);
    try {
      return (raw[name] = await run());
    } catch (error) {
      failures.push(`${name}: ${error instanceof Error ? error.message : String(error)}`);
      return null;
    }
  }
  const list = (value: unknown): Row[] => (Array.isArray(value) ? (value as Row[]) : []);
  const get = (path: string, query?: Record<string, string | number>) =>
    client.request("GET", path, query ? { query } : {});

  const preference = (await attempt("preference", () => client.request("POST", "/open/v1/preference"))) as Row | null;
  const projects = list(await attempt("projects", () => get("/open/v1/project")));
  const groups = list(await attempt("groups", () => get("/open/v1/project/group")));
  const tags = list(await attempt("tags", () => get("/open/v1/tag")));

  const columns: Row[] = [];
  const openTasks: RawTask[] = [];
  let openFromClosed = 0;
  for (const [i, project] of projects.entries()) {
    const id = String(project.id);
    columns.push(...list(await attempt(`columns #${i + 1}`, () => get(`/open/v1/project/${id}/column`))));
    const data = (await attempt(`data #${i + 1}`, () => get(`/open/v1/project/${id}/data`))) as Row | null;
    const tasks = list(data?.tasks) as RawTask[];
    openTasks.push(...tasks);
    if (project.closed === true) openFromClosed += tasks.length;
  }
  const inbox = (await attempt("data inbox", () => get("/open/v1/project/inbox/data"))) as Row | null;
  const inboxOpen = list(inbox?.tasks) as RawTask[];
  openTasks.push(...inboxOpen);

  const projectIds = projects.map((p) => String(p.id));
  const scope = [...projectIds, "inbox"];
  const closedIds = projects.filter((p) => p.closed === true).map((p) => String(p.id));
  const horizon = new Date(now.getTime() + 366 * DAY);

  async function sweep(name: string, path: "completed" | "filter", to: Date, extra: { status?: number[]; projectIds?: string[] }) {
    const byId = new Map<string, RawTask>();
    let received = 0;
    for (const [from, until] of [[EPOCH, HISTORY_START] as const, ...months(HISTORY_START, to)]) {
      const label = `${name} ${from.toISOString().slice(0, 7)}`;
      const rows = await attempt(label, () =>
        fetchTasks(client, { path: `/open/v1/task/${path}`, from, to: until, ...extra }, scope),
      );
      received += rows?.length ?? 0;
      for (const task of rows ?? []) byId.set(task.id, task);
    }
    return { tasks: [...byId.values()], received };
  }

  const completed = await sweep("completed", "completed", now, {});
  const filterOpen = await sweep("filter status=0", "filter", horizon, { status: [0] });
  const filterDone = await sweep("filter status=2", "filter", horizon, { status: [2] });
  const filterDropped = await sweep("filter status=-1", "filter", horizon, { status: [-1] });

  // Пастка 4: чи видно архівовані списки та Inbox без явних projectIds.
  const completedClosed = closedIds.length
    ? await sweep("completed closed", "completed", now, { projectIds: closedIds })
    : { tasks: [], received: 0 };
  const completedInbox = await sweep("completed inbox", "completed", now, { projectIds: ["inbox"] });
  const seenCompleted = new Set(completed.tasks.map((t) => t.id));
  const missing = (tasks: RawTask[]) => tasks.filter((t) => !seenCompleted.has(t.id)).length;

  const focus: Row[] = [];
  for (const type of [0, 1]) {
    for (let from = HISTORY_START.getTime(); from < now.getTime(); from += 30 * DAY) {
      const to = Math.min(from + 30 * DAY, now.getTime());
      const rows = await attempt(`focus type=${type} ${iso(from)}`, () =>
        get("/open/v1/focus", {
          from: formatApiDate(new Date(from)).replace(/\.\d+/, ""),
          to: formatApiDate(new Date(to)).replace(/\.\d+/, ""),
          type,
        }),
      );
      focus.push(...list(rows));
    }
  }

  const habits = list(await attempt("habits", () => get("/open/v1/habit")));
  const sections = list(await attempt("habit sections", () => get("/open/v1/habit/sections")));
  const checkins = habits.length
    ? list(
        await attempt("habit checkins", () =>
          get("/open/v1/habit/checkins", {
            habitIds: habits.map((h) => String(h.id)).join(","),
            from: 20250101,
            to: Number(now.toISOString().slice(0, 10).replaceAll("-", "")),
          }),
        ),
      )
    : null;

  const all = new Map<string, RawTask>();
  for (const source of [completedClosed, completedInbox, filterOpen, filterDone, filterDropped, completed]) {
    for (const task of source.tasks) all.set(task.id, task);
  }
  for (const task of openTasks) all.set(task.id, task);
  const tasks = [...all.values()];

  const known = new Set(projectIds);
  const unlisted = new Set(tasks.map((t) => String(t.projectId)).filter((id) => !known.has(id)));
  const control = controlWeek(tasks, projects);
  const total = control.reduce((a, r) => ({ b: a.b + r.blocks, m: a.m + r.minutes }), { b: 0, m: 0 });

  const report = [
    "# Розвідка TickTick Open API",
    "",
    `Згенеровано \`npm run probe\` ${now.toISOString().slice(0, 16).replace("T", " ")} UTC. HTTP-запитів: ${client.requestCount()}.`,
    "Тут лише агрегати. Сирі відповіді лежать у `data/probe/`, яка не потрапляє в git.",
    "",
    "## Кількість записів",
    "",
    table(["Джерело", "Записів"], [
      ["Списки (з них архівовані)", `${projects.length} (${closedIds.length})`],
      ["Групи списків", groups.length],
      ["Колонки", columns.length],
      ["Теги", tags.length],
      ["Відкриті задачі через `/data` (з архівованих)", `${openTasks.length} (${openFromClosed})`],
      ["Відкриті в Inbox через `/project/inbox/data`", inbox ? inboxOpen.length : "запит не спрацював"],
      ["`task/completed`: унікальних / отримано", `${completed.tasks.length} / ${completed.received}`],
      ["`task/filter` status 0", filterOpen.tasks.length],
      ["`task/filter` status 2", filterDone.tasks.length],
      ["`task/filter` status −1", filterDropped.tasks.length],
      ["Фокус-сесії", focus.length],
      ["Звички / секції", `${habits.length} / ${sections.length}`],
      ["Відмітки звичок", checkins === null ? "не запитувались: звичок немає" : checkins.length],
      ["Усього унікальних задач", tasks.length],
    ]),
    "",
    `Часовий пояс акаунта: \`${String(preference?.timeZone ?? "невідомо")}\`.`,
    "",
    "## Найстаріші дати",
    "",
    table(["Поле", "Найстаріша", "Найновіша"], [
      ...["startDate", "completedTime", "createdTime"].map((f) => [`\`${f}\``, ...range(tasks.map((t) => time(t[f])))]),
      ["час із `id`", ...range(tasks.map((t) => idTime(t.id)))],
    ]),
    "",
    "## Пастка 2: `createdTime` і `modifiedTime`",
    "",
    ...createdFindings(tasks),
    "",
    "## Пастка 4: архівовані списки та Inbox",
    "",
    table(["Перевірка", "Задач", "Немає у запиті без `projectIds`"], [
      ["`completed` з `projectIds` архівованих списків", completedClosed.tasks.length, missing(completedClosed.tasks)],
      ["`completed` з `projectIds: [\"inbox\"]`", completedInbox.tasks.length, missing(completedInbox.tasks)],
    ]),
    "",
    `Різних \`projectId\` у задачах, яких немає в \`GET /project\`: ${unlisted.size} (зокрема Inbox).`,
    "",
    "## Поля задачі",
    "",
    fieldTable(tasks, DOCUMENTED_TASK_FIELDS),
    "",
    "## Поля інших об'єктів",
    "",
    ...([["Список", projects], ["Група", groups], ["Колонка", columns], ["Тег", tags], ["Фокус", focus], ["Звичка", habits]] as const)
      .flatMap(([name, rows]) => (rows.length ? [`### ${name}`, "", fieldTable(rows), ""] : [])),
    "## Особливості даних",
    "",
    table(["Перевірка", "Задач"], [
      ["На весь день", count(tasks, (t) => t.isAllDay === true)],
      ["Блок із тривалістю", count(tasks, (t) => blockMinutes(t) > 0)],
      ["Початок без тривалості (не на весь день)", count(tasks, (t) => t.isAllDay !== true && !!t.startDate && blockMinutes(t) === 0)],
      ["Без `startDate`", count(tasks, (t) => !t.startDate)],
      ["Порожній `timeZone`", count(tasks, (t) => !t.timeZone)],
      ["Повторювані", count(tasks, (t) => !!t.repeatFlag)],
      ["Із чеклістом", count(tasks, (t) => list(t.items).length > 0)],
      ["Із батьківською задачею", count(tasks, (t) => !!t.parentId)],
      ["Нотатки (`kind = NOTE`)", count(tasks, (t) => t.kind === "NOTE")],
    ]),
    "",
    "## Контрольний тиждень 14–20.12.2026",
    "",
    `Завершених блоків: ${total.b} (очікувалось 36), хвилин: ${total.m} (очікувалось 2090). Розріз за списками виводиться лише на екран.`,
    "",
    "## Помилки запитів",
    "",
    ...(failures.length ? failures.map((f) => `- ${f.replaceAll(/[0-9a-f]{24}/g, "<id>")}`) : ["Немає."]),
    "",
  ].join("\n");

  return { report, control, raw };
}

function controlWeek(tasks: RawTask[], projects: Row[]) {
  const names = new Map(projects.map((p) => [p.id, String(p.name)]));
  const rows = new Map<string, { list: string; blocks: number; minutes: number }>();
  for (const task of tasks) {
    const start = time(task.startDate);
    const minutes = blockMinutes(task);
    if (task.status !== 2 || start === null || start < CONTROL_FROM || start >= CONTROL_TO || minutes === 0) continue;
    const name = names.get(task.projectId) ?? "(список невідомий)";
    const row = rows.get(name) ?? { list: name, blocks: 0, minutes: 0 };
    row.blocks++;
    row.minutes += minutes;
    rows.set(name, row);
  }
  return [...rows.values()].sort((a, b) => b.minutes - a.minutes);
}

function createdFindings(tasks: RawTask[]): string[] {
  const withCreated = tasks.filter((t) => time(t.createdTime) !== null);
  const modified = count(tasks, (t) => time(t.modifiedTime) !== null);
  const lines = [
    `- \`createdTime\` є у ${withCreated.length} із ${tasks.length} задач, \`modifiedTime\` — у ${modified}.`,
    `- Час із \`id\` можна отримати для ${count(tasks, (t) => idTime(t.id) !== null)} задач.`,
  ];
  if (withCreated.length) {
    const close = (rows: RawTask[]) =>
      `${count(rows, (t) => Math.abs((idTime(t.id) ?? Infinity) - time(t.createdTime)!) <= 60_000)} із ${rows.length}`;
    lines.push(
      `- Час із \`id\` збігається з \`createdTime\` (±1 хв): звичайні задачі ${close(withCreated.filter((t) => !t.repeatFlag))}, ` +
        `повторювані ${close(withCreated.filter((t) => !!t.repeatFlag))}.`,
    );
  }
  return lines;
}

function fieldTable(rows: Row[], documented?: Set<string>): string {
  const fields = new Map<string, { filled: number; types: Set<string> }>();
  for (const row of rows) {
    for (const [key, value] of Object.entries(row)) {
      const field = fields.get(key) ?? { filled: 0, types: new Set<string>() };
      field.types.add(value === null ? "null" : Array.isArray(value) ? "array" : typeof value);
      if (value !== null && value !== "" && !(Array.isArray(value) && value.length === 0)) field.filled++;
      fields.set(key, field);
    }
  }
  const body = [...fields].sort(([a], [b]) => a.localeCompare(b)).map(([key, f]) => [
    `\`${key}\``,
    [...f.types].join(", "),
    `${f.filled} із ${rows.length}`,
    ...(documented ? [documented.has(key) ? "так" : "**ні**"] : []),
  ]);
  return table(["Поле", "Тип", "Заповнено", ...(documented ? ["У документації"] : [])], body);
}

function table(head: string[], rows: Array<Array<string | number>>): string {
  return [head, head.map(() => "---"), ...rows].map((r) => `| ${r.join(" | ")} |`).join("\n");
}

function* months(from: Date, to: Date): Generator<readonly [Date, Date]> {
  for (let start = from; start < to; ) {
    const next = new Date(Date.UTC(start.getUTCFullYear(), start.getUTCMonth() + 1, 1));
    yield [start, next < to ? next : to];
    start = next;
  }
}

function blockMinutes(task: Row): number {
  const start = time(task.startDate);
  const due = time(task.dueDate);
  return task.isAllDay === true || start === null || due === null ? 0 : Math.max(0, (due - start) / 60_000);
}

function time(value: unknown): number | null {
  if (typeof value !== "string") return null;
  const ms = Date.parse(value.replace(/([+-]\d{2})(\d{2})$/, "$1:$2"));
  return Number.isNaN(ms) ? null : ms;
}

function idTime(id: string): number | null {
  return /^[0-9a-f]{24}$/.test(id) ? parseInt(id.slice(0, 8), 16) * 1000 : null;
}

function range(values: Array<number | null>): [string, string] {
  const known = values.filter((v) => v !== null);
  if (known.length === 0) return ["немає", "немає"];
  return [iso(known.reduce((a, b) => Math.min(a, b))), iso(known.reduce((a, b) => Math.max(a, b)))];
}

const iso = (ms: number) => new Date(ms).toISOString().slice(0, 10);
const count = <T>(rows: T[], test: (row: T) => boolean) => rows.filter(test).length;
