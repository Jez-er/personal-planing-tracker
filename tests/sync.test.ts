import { PGlite } from "@electric-sql/pglite";
import { asc, eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import { beforeEach, expect, it, vi } from "vitest";
import type { Db } from "../src/db/client.ts";
import * as s from "../src/db/schema.ts";
import { executeSync } from "../src/sync/run.ts";
import { at, FakeTickTick, task } from "./fake-ticktick.ts";

let db: Db;
let api: FakeTickTick;

beforeEach(async () => {
  const pglite = drizzle(new PGlite(), { schema: s });
  await migrate(pglite, { migrationsFolder: "drizzle" });
  db = pglite as unknown as Db;
  api = new FakeTickTick();
});

async function sync(kind: "full" | "partial", utc: string) {
  const now = new Date(`${utc.replace(" ", "T")}:00Z`);
  const [run] = await db.insert(s.syncRuns).values({ kind, trigger: "schedule", status: "running", requestedAt: now, startedAt: now }).returning();
  await executeSync({ db, client: api.client(), snapshotTime: "04:00", clock: () => now }, run!);
  return (await db.select().from(s.syncRuns).where(eq(s.syncRuns.id, run!.id)))[0]!;
}
const byId = async (id: string) => (await db.select().from(s.tasks).where(eq(s.tasks.id, id)))[0]!;
const block = (id: string, start: string, due: string, over = {}) => task(id, { startDate: at(start), dueDate: at(due), ...over });

it("повторна синхронізація не створює дублів", async () => {
  api.tasks = [
    block("a", "2026-02-10 08:00", "2026-02-10 09:00", { tags: ["літо", "літо"], items: [{ id: "i1", title: "Пункт", status: 0 }] }),
    block("b", "2026-02-09 08:00", "2026-02-09 09:00", { status: 2, completedTime: at("2026-02-10 07:00") }),
    task("c"),
  ];
  const tables = [s.tasks, s.taskTags, s.checklistItems, s.projects, s.rawPayloads, s.taskChanges, s.dayPlanItems, s.dayPlanSnapshots];
  const sizes = async () => Promise.all(tables.map(async (t) => (await db.select().from(t)).length));

  expect((await sync("full", "2026-02-10 10:00")).stats).toMatchObject({ tasks: 3, newTasks: 3, changes: 0 });
  const first = await sizes();
  expect(first).toEqual([3, 1, 1, 2, 5, 0, 1, 1]);
  expect((await sync("partial", "2026-02-10 10:30")).stats).toMatchObject({ newTasks: 0, changes: 0 });
  expect((await sync("full", "2026-02-10 11:00")).stats).toMatchObject({ newTasks: 0, changes: 0, markedMissing: 0 });
  expect(await sizes()).toEqual(first);
});

it("записує перенесення в журнал і позначає повторювані", async () => {
  api.tasks = [
    block("a", "2026-02-10 08:00", "2026-02-10 09:00"),
    block("r", "2026-02-10 05:00", "2026-02-10 06:00", { repeatFlag: "RRULE:FREQ=DAILY;INTERVAL=1" }),
  ];
  await sync("full", "2026-02-10 10:00");
  // Той самий момент в іншому записі — не зміна.
  api.tasks[0] = { ...api.tasks[0]!, startDate: "2026-02-10T10:00:00+0200", dueDate: at("2026-02-11 09:00") };
  api.tasks[1] = block("r", "2026-02-11 05:00", "2026-02-11 06:00", { repeatFlag: "RRULE:FREQ=DAILY;INTERVAL=1" });
  await sync("partial", "2026-02-10 10:30");

  const changes = await db.select().from(s.taskChanges).orderBy(asc(s.taskChanges.id));
  expect(changes.map((c) => [c.taskId, c.field, c.newValue, c.recurring])).toEqual([
    ["a", "dueDate", "2026-02-11T09:00:00.000Z", false],
    ["r", "startDate", "2026-02-11T05:00:00.000Z", true],
    ["r", "dueDate", "2026-02-11T06:00:00.000Z", true],
  ]);
});

it("позначає зниклу задачу лише після повної звірки й знімає позначку, коли вона повертається", async () => {
  const gone = task("gone");
  api.tasks = [gone, task("stays")];
  await sync("full", "2026-02-10 10:00");
  api.tasks = [task("stays")];
  await sync("partial", "2026-02-10 10:30");
  expect((await byId("gone")).missingSince).toBeNull();
  expect((await sync("full", "2026-02-10 11:00")).stats).toMatchObject({ markedMissing: 1 });
  expect((await byId("gone")).missingSince).toEqual(new Date("2026-02-10T11:00:00Z"));
  expect((await byId("stays")).missingSince).toBeNull();
  api.tasks.push(gone);
  await sync("partial", "2026-02-10 11:30");
  expect((await byId("gone")).missingSince).toBeNull();
});

it("не вважає задачі зниклими, якщо їхній список або Inbox не відповів", async () => {
  api.tasks = [task("a"), task("in", { projectId: "inbox1" })];
  api.extra["/project/inbox/data"] = { tasks: [api.tasks[1]] };
  await sync("full", "2026-02-10 10:00");
  api.failures = { "/project/garden/data": 404, "/project/inbox/data": 404 };
  const run = await sync("full", "2026-02-10 11:00");
  expect(run).toMatchObject({ status: "success", stats: { markedMissing: 0 } });
  expect(run.warnings).toEqual(["Список 1: HTTP 404", "Inbox: HTTP 404"]);
});

it("помилка посеред синхронізації нічого не змінює в базі", async () => {
  vi.spyOn(console, "error").mockImplementation(() => {});
  api.tasks = [task("a")];
  await sync("full", "2026-02-10 10:00");
  api.tasks = [task("a", { title: "Нова назва" }), task("b")];
  api.failures = { "/project/garden/data": 401 };
  const run = await sync("full", "2026-02-10 11:00");
  expect(run.status).toBe("failed");
  expect(run.error).toContain("не прийняв токен");
  expect(await db.select().from(s.tasks)).toHaveLength(1);
  expect((await byId("a")).title).toBe("Задача a");
});

it("знаходить задачі архівованого списку, якщо без projectIds їх не видно", async () => {
  api.hideClosed = true;
  api.tasks = [block("old", "2025-03-01 08:00", "2025-03-01 09:00", { projectId: "attic", status: 2, completedTime: at("2025-03-01 09:00") })];
  const run = await sync("full", "2026-02-10 10:00");
  expect(await byId("old")).toMatchObject({ projectId: "attic", status: 2 });
  expect(run.stats!.diagnostics!.onlyWithProjectIds).toEqual({ closed: 1, inbox: 0 });
});

it("бере час створення з id, лише коли API його не віддав", async () => {
  const id = "65920080" + "0".repeat(16); // 2024-01-01 00:00 UTC
  api.tasks = [task(id), task("x", { createdTime: at("2026-01-05 10:00") })];
  await sync("full", "2026-02-10 10:00");
  expect(await byId(id)).toMatchObject({ createdTime: new Date("2024-01-01T00:00:00Z"), createdTimeSource: "derived" });
  expect(await byId("x")).toMatchObject({ createdTime: new Date("2026-01-05T10:00:00Z"), createdTimeSource: "api" });
  api.tasks[1] = task("x");
  await sync("partial", "2026-02-10 10:30");
  expect(await byId("x")).toMatchObject({ createdTime: new Date("2026-01-05T10:00:00Z"), createdTimeSource: "api" });
});

it("зберігає ранковий план один раз і не змінює його протягом дня", async () => {
  api.tasks = [
    block("early", "2026-02-10 08:00", "2026-02-10 09:00"),
    block("night", "2026-02-09 21:00", "2026-02-09 23:00"), // 23:00–01:00 за Києвом
    block("yesterday", "2026-02-09 08:00", "2026-02-09 22:00"), // закінчується рівно опівночі
    block("tomorrow", "2026-02-10 22:00", "2026-02-10 23:00"),
    task("party", { isAllDay: true, startDate: at("2026-02-09 22:00"), dueDate: at("2026-02-09 22:00") }),
    task("noZone", { isAllDay: true, timeZone: "", startDate: at("2026-02-10 00:00") }),
  ];
  await sync("full", "2026-02-10 01:00"); // 03:00, ще зарано
  expect(await db.select().from(s.dayPlanSnapshots)).toHaveLength(0);
  await sync("partial", "2026-02-10 02:01");
  api.tasks.push(block("added", "2026-02-10 12:00", "2026-02-10 13:00"));
  await sync("partial", "2026-02-10 09:00");

  expect(await db.select().from(s.dayPlanSnapshots)).toMatchObject([{ day: "2026-02-10", late: false }]);
  const plan = await db.select().from(s.dayPlanItems).orderBy(asc(s.dayPlanItems.taskId));
  expect(plan.map((i) => i.taskId)).toEqual(["early", "night", "noZone", "party"]);
});

it("не бере в план задачу, яку видалили до ранку", async () => {
  api.tasks = [block("a", "2026-02-10 08:00", "2026-02-10 09:00"), block("deleted", "2026-02-10 10:00", "2026-02-10 11:00")];
  await sync("full", "2026-02-09 12:00");
  api.tasks.pop();
  await sync("partial", "2026-02-10 06:00");
  expect((await db.select().from(s.dayPlanItems).where(eq(s.dayPlanItems.day, "2026-02-10"))).map((i) => i.taskId)).toEqual(["a"]);
  expect(await db.select().from(s.dayPlanSnapshots).where(eq(s.dayPlanSnapshots.day, "2026-02-10"))).toMatchObject([{ late: true }]);
});

it("зберігає фокус і звички та не дублює їх", async () => {
  api.extra["/focus"] = [{ id: "f1", type: 1, startTime: at("2026-02-10 08:00"), endTime: at("2026-02-10 08:30"), duration: 1500, pauseDuration: 300 }];
  api.extra["/habit"] = [{ id: "h1", name: "Вода", sectionId: "s1" }];
  api.extra["/habit/sections"] = [{ id: "s1", name: "Ранок" }];
  api.extra["/habit/checkins"] = [{ habitId: "h1", year: 2026, checkins: [{ stamp: 20260209, value: 1, goal: 1, status: 2 }] }];
  await sync("full", "2026-02-10 10:00");
  await sync("partial", "2026-02-10 10:30");
  expect(await db.select().from(s.focusSessions)).toMatchObject([{ id: "f1", duration: 1500 }]);
  expect(await db.select().from(s.habits)).toMatchObject([{ name: "Вода", sectionName: "Ранок" }]);
  expect(await db.select().from(s.habitCheckins)).toMatchObject([{ habitId: "h1", day: "2026-02-09" }]);
});

it("пропускає зіпсований рядок із попередженням і не робить висновків про зникнення", async () => {
  api.tasks = [task("a"), task("b")];
  await sync("full", "2026-02-10 10:00");
  api.tasks = [task("a"), task("b", { startDate: "не дата" })];
  const run = await sync("full", "2026-02-10 11:00");
  expect(run.status).toBe("success");
  expect(run.warnings.join()).toContain("неочікуваному форматі");
  expect((await byId("b")).missingSince).toBeNull();
});
