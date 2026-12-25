import { describe, expect, it } from "vitest";
import { allDayDate, dayBounds, kyivDay, localTime, weekStart } from "../src/time/kyiv.ts";
import { focusWindows, taskWindows } from "../src/sync/collect.ts";
import { dueSync, snapshotStatus, type ScheduleState } from "../src/worker/schedule.ts";

const hours = (day: string) => (dayBounds(day).end.getTime() - dayBounds(day).start.getTime()) / 3_600_000;
const utc = (s: string) => new Date(`${s}:00Z`);

describe("дні у Києві", () => {
  it("враховує перехід на літній і зимовий час", () => {
    expect([hours("2026-03-28"), hours("2026-03-29"), hours("2026-10-25")]).toEqual([24, 23, 25]);
  });
  it("ділить доби опівночі за Києвом, а не за UTC", () => {
    expect(kyivDay(utc("2026-01-10T21:59"))).toBe("2026-01-10");
    expect(kyivDay(utc("2026-01-10T22:00"))).toBe("2026-01-11");
    expect(kyivDay(utc("2026-07-10T21:00"))).toBe("2026-07-11");
  });
  it("починає тиждень у понеділок", () => {
    expect(weekStart("2026-03-01")).toBe("2026-02-23");
    expect(weekStart("2026-03-02")).toBe("2026-03-02");
  });
  it("знаходить 04:00 у день переходу", () => {
    expect(localTime("2026-03-29", "04:00")).toEqual(utc("2026-03-29T01:00"));
    expect(localTime("2026-10-25", "04:00")).toEqual(utc("2026-10-25T02:00"));
  });
});

describe("подія на весь день", () => {
  it.each([
    ["Europe/Kyiv", "2026-01-10T22:00", "2026-01-11"],
    ["Europe/Kiev", "2026-07-10T21:00", "2026-07-11"],
    ["America/New_York", "2026-01-11T05:00", "2026-01-11"],
    [null, "2026-01-11T00:00", "2026-01-11"],
    [null, "2026-01-10T22:00", "2026-01-11"],
    ["Не/Пояс", "2026-01-10T22:00", "2026-01-11"],
  ])("пояс %s, %s → %s", (zone, start, day) => expect(allDayDate(utc(start), zone)).toBe(day));
});

describe("вікна запитів", () => {
  it("фокус понад 30 днів ділиться без прогалин", () => {
    const windows = focusWindows(utc("2026-01-01T00:00"), utc("2026-03-15T12:00"));
    expect(windows).toHaveLength(3);
    for (const [from, to] of windows) expect(to.getTime() - from.getTime()).toBeLessThanOrEqual(30 * 86_400_000);
    expect(windows.slice(1).map(([from]) => from)).toEqual(windows.slice(0, -1).map(([, to]) => to));
    expect(windows.at(-1)![1]).toEqual(utc("2026-03-15T12:00"));
  });
  it("повна звірка покриває вісь часу без прогалин", () => {
    const { scheduled } = taskWindows("full", utc("2026-05-05T10:00"));
    expect(scheduled.slice(1).map(([from]) => from)).toEqual(scheduled.slice(0, -1).map(([, to]) => to));
  });
});

describe("розклад", () => {
  const now = utc("2026-02-10T10:00"); // 12:00 за Києвом
  const ago = (minutes: number) => new Date(now.getTime() - minutes * 60_000);
  const base: ScheduleState = {
    now, snapshotTime: "04:00", lastAttempt: ago(10), lastFullSuccess: ago(60), lastFullAttempt: ago(60), hasSnapshotToday: true,
  };
  it.each<[string, Partial<ScheduleState>, string | null]>([
    ["перший запуск", { lastAttempt: null, lastFullSuccess: null, lastFullAttempt: null, hasSnapshotToday: false }, "full"],
    ["щойно оновлено", {}, null],
    ["минуло 30 хвилин", { lastAttempt: ago(30) }, "partial"],
    ["минув тиждень", { lastAttempt: ago(30), lastFullSuccess: ago(7 * 1440), lastFullAttempt: ago(7 * 1440) }, "full"],
    ["повна звірка нещодавно впала", { lastAttempt: ago(30), lastFullSuccess: null, lastFullAttempt: ago(30) }, "partial"],
    ["час знімка, спроби сьогодні не було", { hasSnapshotToday: false, lastAttempt: ago(9 * 60) }, "partial"],
    ["знімка немає, спроба щойно впала", { hasSnapshotToday: false, lastAttempt: ago(2) }, null],
    ["знімка немає, минуло 5 хвилин", { hasSnapshotToday: false, lastAttempt: ago(5) }, "partial"],
  ])("%s", (_name, over, expected) => expect(dueSync({ ...base, ...over })).toBe(expected));

  it("не знімає план до 04:00 і позначає запізнілий", () => {
    expect(snapshotStatus(utc("2026-02-10T01:59"), "04:00")).toEqual({ day: "2026-02-10", due: false, late: false });
    expect(snapshotStatus(utc("2026-02-10T02:05"), "04:00")).toMatchObject({ due: true, late: false });
    expect(snapshotStatus(utc("2026-02-10T07:00"), "04:00")).toMatchObject({ due: true, late: true });
  });
});
