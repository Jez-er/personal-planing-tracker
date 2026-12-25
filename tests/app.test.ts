import { PGlite } from "@electric-sql/pglite";
import { eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import { beforeEach, expect, it } from "vitest";
import type { Db } from "../src/db/client.ts";
import * as s from "../src/db/schema.ts";
import { exportTasks, toCsv } from "../src/export.ts";
import { factsOf } from "../src/metrics/facts.ts";
import { loadDataset } from "../src/queries/dataset.ts";
import { weeklyMarkdown, weeklyReport } from "../src/report/weekly.ts";
import { confirmDay, setActual } from "../src/review.ts";
import { readSettings, writeSettings } from "../src/settings.ts";
import { ensureDefaultSpheres, exportSpheres, mergeSpheres } from "../src/spheres/store.ts";
import { collect } from "../src/sync/collect.ts";
import { store } from "../src/sync/store.ts";
import { parsePeriod } from "../src/time/period.ts";
import { at, FakeTickTick, task } from "./fake-ticktick.ts";

let db: Db;
const now = new Date("2026-02-11T10:00:00Z");
const range = { from: "2026-02-10", to: "2026-02-11" };

beforeEach(async () => {
  const pglite = drizzle(new PGlite(), { schema: s });
  await migrate(pglite, { migrationsFolder: "drizzle" });
  db = pglite as unknown as Db;
  const api = new FakeTickTick();
  api.tasks = [
    task("walk", { title: "Погуляти в парку", status: 2, startDate: at("2026-02-10 11:00"), dueDate: at("2026-02-10 17:00"), completedTime: at("2026-02-11 08:00") }),
    task("cinema", { title: "Кіно", projectId: "attic", status: 2, startDate: at("2026-02-10 11:30"), dueDate: at("2026-02-10 14:00"), completedTime: at("2026-02-11 08:00") }),
    task("evening", { title: "=Зустріч | вечір", startDate: at("2026-02-11 17:00"), dueDate: at("2026-02-11 18:00") }),
  ];
  await store(db, await collect(api.client(), "full", now), "full", now);
});

const facts = async () => Object.fromEntries(factsOf(await loadDataset(db), range, now.getTime()).map((e) => [e.taskId, [e.minutes, e.source]]));

it("правка факту одразу змінює метрики", async () => {
  expect(await facts()).toEqual({ walk: [210, "assumed"], cinema: [150, "assumed"] });
  await setActual(db, await loadDataset(db), "cinema", "2026-02-10", null, now);
  expect(await facts()).toEqual({ walk: [360, "assumed"] });
  await setActual(db, await loadDataset(db), "walk", "2026-02-10", 300, now);
  expect(await facts()).toEqual({ walk: [300, "confirmed"] });
  await setActual(db, await loadDataset(db), "cinema", "2026-02-10", "plan", now);
  expect(await facts()).toEqual({ walk: [300, "confirmed"], cinema: [150, "confirmed"] });
  const states = await db.select().from(s.blockActuals).orderBy(s.blockActuals.taskId);
  expect(states.map((x) => [x.taskId, x.state, x.plannedMinutes])).toEqual([["cinema", "as_planned", 150], ["walk", "adjusted", 360]]);
});

it("скасований у TickTick блок можна підтвердити з його плановим часом", async () => {
  await db.update(s.tasks).set({ status: -1 }).where(eq(s.tasks.id, "cinema"));
  await setActual(db, await loadDataset(db), "cinema", "2026-02-10", "plan", now);
  expect(await facts()).toEqual({ walk: [210, "assumed"], cinema: [150, "confirmed"] });
});

it("«підтвердити все» не чіпає правок і майбутніх блоків", async () => {
  await setActual(db, await loadDataset(db), "walk", "2026-02-10", 100, now);
  expect(await confirmDay(db, await loadDataset(db), "2026-02-10", now)).toBe(1);
  expect(await facts()).toEqual({ walk: [100, "confirmed"], cinema: [150, "confirmed"] });
  expect(await confirmDay(db, await loadDataset(db), "2026-02-11", now)).toBe(0);
});

it("зміна правила перераховує всю історію, ручне призначення сильніше", async () => {
  await ensureDefaultSpheres(db);
  await mergeSpheres(db, { spheres: [{ name: "Природа", titles: ["парк*"] }, { name: "Архівне", lists: ["горище"] }] });
  const spheres = async () => {
    const ds = await loadDataset(db);
    return Object.fromEntries(ds.tasks.map((t) => [t.id, t.sphereId === null ? null : ds.spheres.get(t.sphereId)!.name]));
  };
  expect(await spheres()).toEqual({ walk: "Природа", cinema: "Архівне", evening: null });
  await db.delete(s.sphereRules).where(eq(s.sphereRules.value, "парк*"));
  const [sport] = await db.select().from(s.spheres).where(eq(s.spheres.name, "Спорт"));
  await db.insert(s.sphereAssignments).values({ taskId: "cinema", sphereId: sport!.id });
  expect(await spheres()).toEqual({ walk: null, cinema: "Спорт", evening: null });
});

it("стартові сфери створюються один раз, імпорт не дублює", async () => {
  await ensureDefaultSpheres(db);
  const all = await db.select().from(s.spheres);
  expect(all.filter((x) => x.counted).map((x) => x.slot)).toEqual([1, 2, 3, 4, 5, 6, 7, 8]);
  await db.delete(s.spheres);
  await ensureDefaultSpheres(db);
  expect(await db.select().from(s.spheres)).toHaveLength(0);
  const config = { spheres: [{ name: "Сад", lists: ["Сад"] }] };
  expect(await mergeSpheres(db, config)).toEqual({ spheres: 1, rules: 1 });
  expect(await mergeSpheres(db, await exportSpheres(db))).toEqual({ spheres: 0, rules: 0 });
});

it("пошкоджені налаштування замінюються типовими", async () => {
  await writeSettings(db, { activeStart: "сім", overloadHours: 8 });
  expect(await readSettings(db)).toEqual({ activeStart: "07:00", activeEnd: "23:00", overloadHours: 8, snapshotTime: "04:00" });
});

it("Markdown і CSV екранують небезпечні символи", async () => {
  const ds = await loadDataset(db);
  const report = weeklyReport(ds, [], parsePeriod({ p: "week" }, "2026-02-11"), now.getTime());
  const markdown = weeklyMarkdown(report, () => "", () => "");
  expect(markdown).toContain("Фактичний час: 6 год (+6 год до минулого тижня)");
  expect(markdown).toContain("| Без сфери | 6 год | 7 год | +6 год |");
  expect(toCsv(exportTasks(ds))).toContain(",'=Зустріч | вечір,");
});
