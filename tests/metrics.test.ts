import { describe, expect, it } from "vitest";
import { allocate, planOf, splitByDay } from "../src/metrics/blocks.ts";
import { backlog, progress, weeklyFlow } from "../src/metrics/backlog.ts";
import { factsOf, groupTime, planEntries, totalMinutes, trust } from "../src/metrics/facts.ts";
import { insights } from "../src/metrics/insights.ts";
import type { Actual, Dataset, Task } from "../src/metrics/model.ts";
import {
  completion, coverage, dayLoads, estimateRatio, freeWindows, heatmap, marking, morning, moves, parseEstimate, structure,
} from "../src/metrics/planning.ts";
import { rowsFor } from "../src/metrics/sets.ts";
import { block, kyiv, makeDataset, makeTask } from "./dataset.ts";

const day = (d: string) => ({ from: d, to: new Date(Date.parse(d) + 86_400_000).toISOString().slice(0, 10) });
const feb10 = day("2026-02-10");
const later = kyiv("2026-03-01 00:00");
const own = (ds: Dataset, range = feb10) => Object.fromEntries(planOf(ds, range).parts.map((p) => [p.task.id, p.own]));
const actual = (over: Partial<Actual>): Actual =>
  ({ id: 1, taskId: null, day: "2026-02-10", minutes: 0, plannedMinutes: null, state: "adjusted", title: null, sphereId: null, comment: null, ...over });

const walk = (over: Partial<Task> = {}) => block("2026-02-10 13:00", "2026-02-10 19:00", { id: "walk", status: 2, ...over });
const cinema = (over: Partial<Task> = {}) => block("2026-02-10 13:30", "2026-02-10 16:00", { id: "cinema", status: 2, sphereId: 2, ...over });

describe("розподіл часу", () => {
  it("кіно всередині прогулянки: 3,5 + 2,5 = 6 год", () => {
    const ds = makeDataset([walk(), cinema()]);
    expect(own(ds)).toEqual({ walk: 210, cinema: 150 });
    expect(planOf(ds, feb10)).toMatchObject({ minutes: 360, overlapMinutes: 150 });
  });

  it("за однакової тривалості хвилину отримує пізніший блок, результат не залежить від порядку", () => {
    const a = block("2026-02-10 10:00", "2026-02-10 11:00", { id: "a" });
    const b = block("2026-02-10 10:30", "2026-02-10 11:30", { id: "b" });
    expect(own(makeDataset([a, b]))).toEqual({ a: 30, b: 60 });
    expect(own(makeDataset([b, a]))).toEqual({ a: 30, b: 60 });
  });

  it("ділить блок через північ між двома днями", () => {
    const parts = splitByDay([block("2026-02-10 23:00", "2026-02-11 01:30")], { from: "2026-02-09", to: "2026-02-13" });
    allocate(parts);
    expect(parts.map((p) => [p.day, p.own])).toEqual([["2026-02-10", 60], ["2026-02-11", 90]]);
  });

  it("у ніч переходу часу рахує справжні хвилини", () => {
    const spring = makeTask({ start: Date.parse("2026-03-29T00:00:00Z"), due: Date.parse("2026-03-29T02:00:00Z") }); // 02:00–05:00 на годиннику
    const autumn = makeTask({ start: Date.parse("2026-10-25T00:00:00Z"), due: Date.parse("2026-10-25T02:00:00Z") }); // 03:00–04:00 на годиннику
    expect(planOf(makeDataset([spring]), day("2026-03-29")).minutes).toBe(120);
    expect(planOf(makeDataset([autumn]), day("2026-10-25")).minutes).toBe(120);
    expect(heatmap(planOf(makeDataset([spring]), day("2026-03-29")))[6]!.flatMap((m, h) => (m ? [[h, m]] : []))).toEqual([[2, 60], [4, 60]]);
  });

  it("не рахує події на весь день, багатоденні, зниклі, нотатки та «Не рахувати»", () => {
    const at = ["2026-02-10 10:00", "2026-02-10 11:00"] as const;
    const ds = makeDataset([
      makeTask({ isAllDay: true, start: kyiv("2026-02-10 00:00"), due: kyiv("2026-02-11 00:00"), allDayDate: "2026-02-10" }),
      block("2026-02-09 08:00", "2026-02-12 08:00"), block(...at, { missing: true }), block(...at, { kind: "NOTE" }), block(...at, { sphereId: 9 }),
    ]);
    expect(planOf(ds, feb10).minutes).toBe(0);
  });

  it("сума сфер дорівнює загальному часу", () => {
    const tasks = Array.from({ length: 60 }, (_, i) => {
      const start = kyiv("2026-02-09 06:00") + ((i * 137) % 2800) * 60_000;
      return makeTask({ start, due: start + (15 + ((i * 53) % 240)) * 60_000, status: 2, sphereId: [1, 2, null][i % 3]! });
    });
    const ds = makeDataset(tasks);
    const range = { from: "2026-02-09", to: "2026-02-13" };
    const plan = planOf(ds, range);
    const facts = factsOf(ds, range, later);
    const rows = groupTime(ds, "sphere", planEntries(plan), facts, []);
    expect(rows.reduce((a, r) => a + r.plan, 0)).toBeCloseTo(plan.minutes);
    expect(rows.reduce((a, r) => a + r.fact, 0)).toBeCloseTo(totalMinutes(facts));
    expect(totalMinutes(facts)).toBeCloseTo(plan.minutes);
    expect(heatmap(plan).flat().reduce((a, b) => a + b)).toBeCloseTo(plan.minutes);
  });
});

describe("факт", () => {
  it("завершене без правки — припущення за планом, відкрите й скасоване — нуль", () => {
    const facts = factsOf(makeDataset([walk(), cinema({ status: 0 }), block("2026-02-10 08:00", "2026-02-10 09:00", { status: -1 })]), feb10, later);
    expect(facts).toMatchObject([{ taskId: "walk", minutes: 360, source: "assumed" }]);
  });

  it("блок, відмічений наперед, стає фактом лише після свого кінця", () => {
    expect(factsOf(makeDataset([walk()]), feb10, kyiv("2026-02-10 18:00"))).toEqual([]);
  });

  it("правка важливіша за фокус, фокус — за припущення", () => {
    const tasks = ["08", "10", "12"].map((h, i) => block(`2026-02-10 ${h}:00`, `2026-02-10 ${h}:50`, { id: `b${i}`, status: 2 }));
    const session = (taskId: string, h: string) => ({ id: taskId, type: 1, taskId, start: kyiv(`2026-02-10 ${h}:00`), end: kyiv(`2026-02-10 ${h}:40`), pauseSeconds: 600, segments: [] });
    const ds = makeDataset(tasks, { actuals: [actual({ taskId: "b0", minutes: 20, plannedMinutes: 50 })], focus: [session("b0", "08"), session("b1", "10")] });
    const facts = factsOf(ds, feb10, later);
    expect(facts.map((e) => [e.taskId, Math.round(e.minutes), e.source])).toEqual([["b0", 20, "confirmed"], ["b1", 30, "measured"], ["b2", 50, "assumed"]]);
    expect(trust(facts)).toEqual({ confirmed: 0.2, measured: 0.3, assumed: 0.5 });
  });

  it("«не робив» звільняє час для довшого блоку", () => {
    const ds = makeDataset([walk(), cinema()], { actuals: [actual({ taskId: "cinema", state: "skipped" })] });
    expect(factsOf(ds, feb10, later)).toMatchObject([{ taskId: "walk", minutes: 360, source: "assumed" }]);
  });

  it("правка лишається у своєму дні, навіть якщо задачу перенесли або видалили", () => {
    const moved = block("2026-02-12 08:00", "2026-02-12 09:00", { id: "m", missing: true });
    const ds = makeDataset([moved], { actuals: [actual({ taskId: "m", minutes: 45 }), actual({ id: 2, title: "Прогулянка", state: "unplanned", minutes: 30, sphereId: 2 })] });
    expect(factsOf(ds, feb10, later).map((e) => [e.title, e.minutes])).toEqual([[moved.title, 45], ["Прогулянка", 30]]);
  });
});

describe("виконання", () => {
  it("завершені ÷ (завершені + скасовані + прострочені), майбутнє не враховано", () => {
    const at = (h: number, status: number, minutes = 60) => {
      const start = kyiv("2026-02-10 00:00") + h * 3_600_000;
      return makeTask({ start, due: start + minutes * 60_000, status });
    };
    const c = completion(makeDataset([at(8, 2), at(9, 2), at(10, 2, 120), at(12, -1), at(13, 0), at(20, 0)]), feb10, kyiv("2026-02-10 15:00"));
    expect(c.byCount).toEqual({ part: 3, of: 5, value: 0.6 });
    expect(c.byMinutes).toMatchObject({ part: 240, of: 360 });
  });
  it("за малої кількості записів відсотка немає", () => {
    expect(completion(makeDataset([walk()]), feb10, later).byCount).toEqual({ part: 1, of: 1, value: null });
  });
  it("подія на весь день прострочена лише після кінця дня", () => {
    const party = makeTask({ isAllDay: true, start: kyiv("2026-02-10 00:00"), due: kyiv("2026-02-10 00:00"), allDayDate: "2026-02-10" });
    expect(completion(makeDataset([party]), feb10, kyiv("2026-02-10 23:00")).overdue).toHaveLength(0);
    expect(completion(makeDataset([party]), feb10, kyiv("2026-02-11 00:00")).overdue).toHaveLength(1);
  });
});

it("ранковий план: зроблено, перенесено, скасовано, прострочено, додано", () => {
  const item = (t: Task, start = t.start) => ({ taskId: t.id, title: t.title, projectId: t.projectId, status: 0, start, isAllDay: false });
  const done = block("2026-02-10 08:00", "2026-02-10 09:00", { status: 2 });
  const moved = block("2026-02-12 08:00", "2026-02-12 09:00", { status: 2 });
  const late = block("2026-02-10 10:00", "2026-02-10 11:00");
  const gone = block("2026-02-10 11:00", "2026-02-10 12:00", { missing: true });
  // Повторювана: оригінал пішов на завтра, виконана копія має інший id.
  const series = block("2026-02-11 07:00", "2026-02-11 07:30", { title: "Зарядка", recurring: true });
  const copy = block("2026-02-10 07:00", "2026-02-10 07:30", { title: "Зарядка", status: 2 });
  const extra = block("2026-02-10 15:00", "2026-02-10 16:00", { id: "extra", status: 2 });
  const ds = makeDataset([done, moved, late, gone, series, copy, extra], {
    snapshots: [{ day: "2026-02-10", late: true, items: [item(done), item(moved, kyiv("2026-02-10 09:00")), item(late), item(gone), item(series, copy.start)] }],
  });
  const m = morning(ds, feb10, later);
  expect(m.items.map((i) => i.outcome)).toEqual(["done", "moved", "overdue", "cancelled", "done"]);
  expect(m.added.map((r) => r.taskId)).toEqual(["extra"]);
  expect(m).toMatchObject({ days: 1, lateDays: 1, rate: { part: 2, of: 5, value: 0.4 } });
});

it("коефіцієнт оцінки: медіана лише від 5 підтверджених блоків", () => {
  const tasks = Array.from({ length: 6 }, (_, i) => block(`2026-02-10 0${i + 1}:00`, `2026-02-10 0${i + 1}:40`, { id: `e${i}`, status: 2 }));
  const actuals = [20, 40, 60, 80, 100].map((minutes, i) => actual({ id: i, taskId: `e${i}`, minutes, plannedMinutes: 40 }));
  const run = (n: number) => estimateRatio(factsOf(makeDataset(tasks, { actuals: actuals.slice(0, n) }), feb10, later));
  expect(run(5)).toMatchObject({ median: 1.5, bySphere: [{ sphereId: 1, median: 1.5 }] });
  expect(run(5).rows).toHaveLength(5);
  expect(run(4).median).toBeNull();
});

it.each<[string | null, number | null]>([
  ["~2 год", 120], ["30 хв", 30], ["1.5 год", 90], ["1,5 години", 90], ["Зробити за 1 год 30 хв, не більше", 90], ["~45хв", 45], ["2 h", 120],
  ["", null], [null, null], ["3 годинники", null], ["версія 2", null], ["купити 2 гарбузи", null], ["0 хв", null],
])("оцінка в тексті %j → %j", (text, minutes) => expect(parseEstimate(text)).toBe(minutes));

it("перенесення: лише зміна дня, без повторюваних і першого планування", () => {
  const t = block("2026-02-12 08:00", "2026-02-12 09:00", { id: "x" });
  const move = (from: string | null, to: string, recurring = false) => ({ taskId: "x", from: from ? kyiv(from) : null, to: kyiv(to), recurring, noticedAt: kyiv("2026-02-10 12:00") });
  const ds = makeDataset([t], { moves: [
    move("2026-02-10 08:00", "2026-02-11 08:00"), move("2026-02-11 08:00", "2026-02-12 08:00"),
    move("2026-02-12 08:00", "2026-02-12 09:00"), move(null, "2026-02-10 08:00"), move("2026-02-10 08:00", "2026-02-11 08:00", true),
  ] });
  expect(moves(ds, feb10)).toMatchObject({ total: 2, byTask: [{ count: 2 }] });
});

it("структура дня: довгі, короткі, перемикання, вільні вікна, покриття", () => {
  const ds = makeDataset([
    block("2026-02-10 08:00", "2026-02-10 10:00"), block("2026-02-10 10:00", "2026-02-10 10:20", { sphereId: 2 }),
    block("2026-02-10 11:00", "2026-02-10 11:20", { sphereId: 2 }), block("2026-02-10 11:30", "2026-02-10 12:30"), block("2026-02-10 22:30", "2026-02-11 00:00"),
  ]);
  const plan = planOf(ds, feb10);
  const s = structure(ds, plan, feb10);
  expect([s.long.length, s.short.length, s.switchesPerDay, s.freeCount]).toEqual([3, 2, 2, 2]);
  expect(freeWindows(ds, plan, "2026-02-10")).toEqual([
    { start: kyiv("2026-02-10 10:20"), end: kyiv("2026-02-10 11:00") }, { start: kyiv("2026-02-10 12:30"), end: kyiv("2026-02-10 22:30") },
  ]);
  expect(coverage(ds, plan, feb10)).toBeCloseTo((120 + 20 + 20 + 60 + 30) / 960);
  expect(dayLoads(makeDataset([block("2026-02-10 08:00", "2026-02-10 18:01")]), planOf(makeDataset([block("2026-02-10 08:00", "2026-02-10 18:01")]), feb10), feb10)[0]!.overloaded).toBe(true);
});

it("затримка відмітки рахується від кінця блоку", () => {
  const rows = [-120, 10, 600, 900, 1440].map((delay) => cinema({ id: `d${delay}`, completed: kyiv("2026-02-10 16:00") + delay * 60_000 }));
  rows[0]!.completed = kyiv("2026-02-10 12:00");
  const m = marking(makeDataset(rows), feb10);
  expect(m.medianMinutes).toBe(600);
  expect([m.otherDay.part, m.beforeStart.part, m.onTime.part]).toEqual([3, 1, 1]);
});

it("беклог: без дати, прострочені, вік, потік і прогрес", () => {
  const now = kyiv("2026-02-11 12:00");
  const parent = makeTask({ id: "p", created: kyiv("2026-01-12 10:00"), checklist: { done: 1, total: 2 } });
  const ds = makeDataset([
    parent, makeTask({ parentId: "p", status: 2, created: kyiv("2026-02-10 10:00"), completed: kyiv("2026-02-10 20:00") }),
    makeTask({ parentId: "p", status: -1 }), block("2026-02-10 08:00", "2026-02-10 09:00", { created: kyiv("2026-02-01 10:00") }),
  ]);
  const b = backlog(ds, now);
  expect([b.tasks.length, b.noDate.length, b.overdue.length, b.medianAge]).toEqual([2, 1, 1, 20]);
  expect(progress(ds)).toMatchObject([{ done: 2, total: 3 }]);
  expect(weeklyFlow(ds, now, 2)).toEqual([{ week: "2026-02-02", created: 0, completed: 0 }, { week: "2026-02-09", created: 1, completed: 1 }]);
});

describe("деталізація і спостереження", () => {
  const week = { from: "2026-02-09", to: "2026-02-16" };
  const tasks = Array.from({ length: 6 }, (_, i) => block(`2026-02-1${i} 08:00`, `2026-02-1${i} 10:00`, { status: 2 }));
  const ds = makeDataset(tasks);

  it("рядки дають ту саму суму, що й число", () => {
    const sumOf = (rows: Array<{ minutes?: number | undefined }>) => rows.reduce((a, r) => a + (r.minutes ?? 0), 0);
    expect(sumOf(rowsFor(ds, "fact", week, {}, later))).toBe(720);
    expect(sumOf(rowsFor(ds, "fact", week, { sphere: "1", day: "2026-02-10" }, later))).toBe(120);
    expect(sumOf(rowsFor(ds, "plan", week, { weekday: "1", hour: "9" }, later))).toBe(60);
    expect(rowsFor(ds, "fact", week, { sphere: "2" }, later)).toEqual([]);
  });

  it("мовчить, якщо записів менше п'яти", () => {
    const facts = factsOf(ds, week, later);
    const run = (n: number) => insights({ ds, range: week, now: later, previous: { from: "2026-02-02", to: "2026-02-09" }, previousNow: later, facts: facts.slice(0, n), previousFacts: [], loads: [], comparedTo: "до минулого тижня" });
    expect(run(4)).toEqual([]);
    expect(run(6)).toMatchObject([{ text: "Сад: +12 год до минулого тижня", set: "fact", filter: { sphere: "1" } }]);
  });
});
