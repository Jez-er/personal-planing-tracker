import { DateTime } from "luxon";

export const ZONE = "Europe/Kyiv";

/** Календарний день у Києві, YYYY-MM-DD. */
export const kyivDay = (at: Date): string => DateTime.fromJSDate(at, { zone: ZONE }).toISODate()!;

const boundsCache = new Map<string, { start: Date; end: Date }>();

/** Межі дня [start, end) в UTC. У дні переходу часу день триває 23 або 25 годин. */
export function dayBounds(day: string): { start: Date; end: Date } {
  const cached = boundsCache.get(day);
  if (cached) return cached;
  const start = DateTime.fromISO(day, { zone: ZONE }).startOf("day");
  const bounds = { start: start.toJSDate(), end: start.plus({ days: 1 }).toJSDate() };
  boundsCache.set(day, bounds);
  return bounds;
}

export const addDays = (day: string, days: number): string =>
  DateTime.fromISO(day, { zone: ZONE }).plus({ days }).toISODate()!;

/** Понеділок тижня, до якого належить день. */
export const weekStart = (day: string): string => DateTime.fromISO(day, { zone: ZONE }).startOf("week").toISODate()!;

export const monthStart = (day: string): string => `${day.slice(0, 7)}-01`;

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
