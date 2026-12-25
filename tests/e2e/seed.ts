import { createDb, createPool, runMigrations } from "../../src/db/client.ts";
import * as s from "../../src/db/schema.ts";
import { ensureDefaultSpheres, mergeSpheres } from "../../src/spheres/store.ts";
import { collect } from "../../src/sync/collect.ts";
import { store } from "../../src/sync/store.ts";
import { addDays, dayBounds, kyivDay, localTime, weekStart } from "../../src/time/kyiv.ts";
import { FakeTickTick, task } from "../fake-ticktick.ts";

// Наповнює ОКРЕМУ тестову базу вигаданими даними. Базу з іншою назвою не чіпає.
const url = new URL(process.env.DATABASE_URL ?? "");
if (!/(e2e|test)/.test(url.pathname)) throw new Error("Назва тестової бази має містити e2e або test");
const pool = createPool();
await pool.query("drop schema if exists public cascade; create schema public; drop schema if exists drizzle cascade");
await runMigrations(pool);
const db = createDb(pool);

const today = kyivDay(new Date());
const iso = (ms: number) => new Date(ms).toISOString().replace("Z", "+0000");
const api = new FakeTickTick();
api.projects = [["garden", "Сад"], ["guitar", "Гітара"], ["home", "Дім"], ["course", "Курс кераміки"], ["trips", "Мандрівки"], ["ideas", "Ідеї"]].map(([id, name]) => ({ id, name }));
const plan: Array<[project: string, title: string, start: string, minutes: number]> = [
  ["home", "Прибирання кухні", "08:00", 25], ["course", "Ліпити вазу", "09:00", 120], ["garden", "Полити розсаду", "11:15", 45], ["guitar", "Вправи на перебір", "14:00", 60],
  ["trips", "Прогулянка набережною", "16:00", 180], ["trips", "Кіно просто неба", "16:30", 90], ["guitar", "Розучити пісню", "20:00", 75],
];
let n = 0;
const id = (created: number) => Math.floor(created / 1000).toString(16).padStart(8, "0") + (++n).toString(16).padStart(16, "0");
for (let offset = -70; offset <= 6; offset++) {
  const day = addDays(today, offset);
  for (const [i, [projectId, title, time, minutes]] of plan.entries()) {
    if ((offset * 7 + i * 3 + 700) % 5 === 0) continue;
    const start = localTime(day, time).getTime();
    const created = start - (1 + (i % 4)) * 86_400_000;
    const status = offset >= 0 ? 0 : (offset + i + 100) % 9 === 0 ? -1 : (offset + i + 100) % 7 === 0 ? 0 : 2;
    api.tasks.push(task(id(created), {
      projectId, title, status, startDate: iso(start), dueDate: iso(start + minutes * 60_000), createdTime: iso(created), content: i === 1 ? "~3 год разом із сушінням" : "",
      ...(status === 2 ? { completedTime: iso(start + minutes * 60_000 + 14 * 3_600_000) } : {}),
    }));
  }
}
const parent = task(id(Date.now() - 90 * 86_400_000), { projectId: "ideas", title: "Збудувати теплицю", items: [{ id: "1", title: "Креслення", status: 1 }, { id: "2", title: "Матеріали", status: 0 }, { id: "3", title: "Фундамент", status: 0 }] });
const party = dayBounds(addDays(today, -1)).start.getTime();
api.tasks.push(parent, task(id(Date.now() - 40 * 86_400_000), { projectId: "ideas", title: "Вибрати телескоп" }),
  task(id(party), { projectId: "ideas", title: "День подяки деревам", isAllDay: true, startDate: iso(party), dueDate: iso(party) }));

const now = new Date();
await store(db, await collect(api.client(), "full", now), "full", now);
await ensureDefaultSpheres(db);
await mergeSpheres(db, { spheres: [
  { name: "Самоосвіта", lists: ["Курс*"] }, { name: "Побут", lists: ["Дім", "Сад"] }, { name: "Проєкти", lists: ["Гітара"] }, { name: "Відпочинок і події", lists: ["Мандрівки"] },
] });

const rows = await db.select().from(s.tasks);
for (let offset = -10; offset <= 0; offset++) {
  const day = addDays(today, offset);
  await db.insert(s.dayPlanSnapshots).values({ day, takenAt: localTime(day, "04:01"), late: offset === -3 });
  const items = rows.filter((t) => t.startDate && !t.isAllDay && kyivDay(t.startDate) === day).slice(1);
  if (items.length) await db.insert(s.dayPlanItems).values(items.map((t) => ({ day, taskId: t.id, title: t.title, projectId: t.projectId, status: 0, startDate: t.startDate, dueDate: t.dueDate, isAllDay: false })));
}
const wanderer = rows.find((t) => t.status === 0 && t.startDate && t.startDate > now)!;
await db.insert(s.taskChanges).values(Array.from({ length: 5 }, (_, i) => ({
  taskId: wanderer.id, field: "startDate", oldValue: addIso(wanderer.startDate!, i - 5), newValue: addIso(wanderer.startDate!, i - 4), recurring: false, noticedAt: new Date(now.getTime() - i * 60_000),
})));
await db.insert(s.goals).values({ name: "Кераміка щотижня", period: "week" });
const [study] = (await db.select().from(s.spheres)).filter((x) => x.name === "Самоосвіта");
await db.insert(s.goalVersions).values({ goalId: 1, effectiveFrom: addDays(weekStart(today), -28), type: "min_hours", target: 6, scope: "sphere", scopeValue: String(study!.id) });
await db.insert(s.settings).values({ key: "worker", value: { at: "2100-01-01T00:00:00Z", hasToken: true } });
await db.insert(s.syncRuns).values({ kind: "full", trigger: "schedule", status: "success", requestedAt: now, startedAt: now, finishedAt: now });
await pool.end();

function addIso(date: Date, days: number): string {
  return new Date(date.getTime() + days * 86_400_000).toISOString();
}
