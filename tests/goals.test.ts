import { describe, expect, it } from "vitest";
import { evaluateGoal, goalHistory, goalStreak, type Goal, type GoalVersion } from "../src/metrics/goals.ts";
import { previousNow, parsePeriod } from "../src/time/period.ts";
import { compileRule, createMatcher, type Rule } from "../src/spheres/match.ts";
import { block, kyiv, makeDataset } from "./dataset.ts";

const version = (over: Partial<GoalVersion> = {}): GoalVersion => ({ effectiveFrom: "2026-01-26", type: "min_hours", target: 6, scope: "sphere", scopeValue: "1", ...over });
const goal = (versions = [version()], over: Partial<Goal> = {}): Goal => ({ id: 1, name: "Сад", period: "week", archivedOn: null, versions, ...over });
const now = kyiv("2026-02-11 12:00"); // середа

describe("цілі", () => {
  const ds = makeDataset([
    block("2026-02-09 08:00", "2026-02-09 12:00", { status: 2 }),
    block("2026-02-12 08:00", "2026-02-12 09:00"),
    block("2026-02-13 08:00", "2026-02-13 12:00", { sphereId: 2 }),
    block("2026-02-02 08:00", "2026-02-02 15:00", { status: 2 }),
    block("2026-01-27 08:00", "2026-01-27 09:00", { status: 2 }),
  ]);

  it("4 з 6 год, ще 1 год у плані, бракує 1 год", () => {
    expect(evaluateGoal(ds, goal(), "2026-02-09", now)).toMatchObject({ done: 4, planned: 1, missing: 1, finished: false, met: null });
  });

  it("історія та серія: поточний період у серію не входить", () => {
    const history = goalHistory(ds, goal(), now);
    expect(history.map((r) => [r.range.from, r.done, r.met])).toEqual([["2026-02-09", 4, null], ["2026-02-02", 7, true], ["2026-01-26", 1, false]]);
    expect(goalStreak(history)).toBe(1);
  });

  it("зміна цілі не переписує минулі періоди", () => {
    const edited = goal([version(), version({ effectiveFrom: "2026-02-09", target: 20, scopeValue: "2" })]);
    expect(goalHistory(ds, edited, now).slice(1)).toEqual(goalHistory(ds, goal(), now).slice(1));
    expect(evaluateGoal(ds, edited, "2026-02-09", now)).toMatchObject({ done: 0, planned: 4, missing: 16 });
  });

  it("максимум годин провалюється одразу після перевищення", () => {
    const max = (target: number) => evaluateGoal(ds, goal([version({ type: "max_hours", target })]), "2026-02-09", now)!.met;
    expect([max(3), max(5)]).toEqual([false, null]);
  });

  it("кількість завершених і виконання плану", () => {
    const run = (v: Partial<GoalVersion>) => evaluateGoal(ds, goal([version({ scope: "all", scopeValue: null, ...v })]), "2026-02-09", now);
    expect(run({ type: "completed_count", target: 5 })).toMatchObject({ done: 1, planned: 2, missing: 2 });
    expect(run({ type: "completion_rate", target: 80 })).toMatchObject({ done: 100, met: null });
  });

  it("архівована ціль зберігає історію, але далі не рахується", () => {
    expect(goalHistory(ds, goal([version()], { archivedOn: "2026-02-04" }), now).map((r) => r.range.from)).toEqual(["2026-02-02", "2026-01-26"]);
  });
});

describe("правила сфер", () => {
  const task = { title: "Купити квитки: Кіно, 19:00", tags: ["Дозвілля"], columnName: "У роботі", projectName: "Події 2026" };
  const test = (kind: Rule["kind"], value: string, over = {}) => compileRule({ kind, value })({ ...task, ...over });

  it("назва: ціле слово без урахування регістру", () => {
    expect([test("title", "кіно"), test("title", "кін"), test("title", "кін*"), test("title", "купити квитки"), test("title", "")]).toEqual([true, false, true, true, false]);
    expect(test("title", "обід*", { title: "Післяобідній сон" })).toBe(false);
    expect(test("title", "c++", { title: "Вчити C++ щодня" })).toBe(true);
  });
  it("тег, колонка і список: повний збіг, зірочка дозволена", () => {
    expect([test("tag", "дозвілля"), test("column", "у роботі"), test("list", "події"), test("list", "події*")]).toEqual([true, true, false, true]);
  });
  it("порядок: назва, тег, колонка, список", () => {
    const rule = (id: number, kind: Rule["kind"], value: string): Rule => ({ id, sphereId: id, kind, value, position: 0 });
    const rules = [rule(1, "list", "події*"), rule(2, "column", "у роботі"), rule(3, "tag", "дозвілля"), rule(4, "title", "кіно")];
    expect(createMatcher(rules)(task)?.id).toBe(4);
    expect(createMatcher(rules.slice(0, 3))(task)?.id).toBe(3);
    expect(createMatcher(rules)({ ...task, title: "Інше", tags: [], columnName: null })?.id).toBe(1);
    expect(createMatcher([])(task)).toBeNull();
  });
});

describe("періоди", () => {
  it.each([
    [{}, "2026-02-09", "2026-02-16", "2026-02-02"],
    [{ p: "month", d: "2026-01-31" }, "2026-01-01", "2026-02-01", "2025-12-01"],
    [{ p: "year" }, "2026-01-01", "2027-01-01", "2025-01-01"],
    [{ p: "custom", from: "2026-02-01", to: "2026-02-10" }, "2026-02-01", "2026-02-11", "2026-01-22"],
    [{ p: "custom", from: "2026-02-10", to: "2026-02-01" }, "2026-02-09", "2026-02-16", "2026-02-02"],
    [{ p: "week", d: "2026-02-31" }, "2026-02-09", "2026-02-16", "2026-02-02"],
  ])("%j", (params, from, to, previous) => {
    const p = parsePeriod(params, "2026-02-11");
    expect([p.range.from, p.range.to, p.previous.from]).toEqual([from, to, previous]);
  });
  it("незавершений тиждень порівнюється з тим самим моментом попереднього", () => {
    const p = parsePeriod({}, "2026-02-11");
    expect(previousNow(p, now)).toBe(kyiv("2026-02-04 12:00"));
    expect(previousNow(p, kyiv("2026-03-01 00:00"))).toBe(kyiv("2026-02-09 00:00"));
  });
});
