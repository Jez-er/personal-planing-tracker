import { DateTime } from "luxon";

export const ZONE = "Europe/Kyiv";

/** Календарний день у Києві, YYYY-MM-DD. */
export const kyivDay = (at: Date): string => DateTime.fromJSDate(at, { zone: ZONE }).toISODate()!;

/** Межі дня [start, end) в UTC. У дні переходу часу день триває 23 або 25 годин. */
export function dayBounds(day: string): { start: Date; end: Date } {
  const start = DateTime.fromISO(day, { zone: ZONE }).startOf("day");
  return { start: start.toJSDate(), end: start.plus({ days: 1 }).toJSDate() };
}

export const addDays = (day: string, days: number): string =>
  DateTime.fromISO(day, { zone: ZONE }).plus({ days }).toISODate()!;

/** Понеділок тижня, до якого належить день. */
export const weekStart = (day: string): string => DateTime.fromISO(day, { zone: ZONE }).startOf("week").toISODate()!;

/** Момент, коли в Києві цього дня настає час HH:mm. */
export function localTime(day: string, hhmm: string): Date {
  const [hour, minute] = hhmm.split(":").map(Number);
  return DateTime.fromISO(day, { zone: ZONE }).set({ hour, minute }).toJSDate();
}

/**
 * День події на весь день. TickTick зберігає північ у поясі задачі.
 * Якщо пояс порожній, північ UTC означає дату в UTC, інакше це північ за Києвом.
 */
export function allDayDate(start: Date, timeZone: string | null): string {
  const zoned = DateTime.fromJSDate(start, { zone: timeZone || (start.getTime() % 86_400_000 === 0 ? "UTC" : ZONE) });
  return zoned.isValid ? zoned.toISODate() : kyivDay(start);
}
