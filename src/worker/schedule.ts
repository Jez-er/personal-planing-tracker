import { kyivDay, localTime } from "../time/kyiv.ts";

const MINUTE = 60_000;
export const SYNC_INTERVAL = 30 * MINUTE;
const FULL_INTERVAL = 7 * 24 * 60 * MINUTE;
const FULL_RETRY = 6 * 60 * MINUTE;
const SNAPSHOT_RETRY = 5 * MINUTE;
/** Знімок, зроблений пізніше ніж за пів години після призначеного часу, вважається запізнілим. */
const LATE_AFTER = 30 * MINUTE;

export interface ScheduleState {
  now: Date;
  snapshotTime: string;
  lastAttempt: Date | null;
  lastFullSuccess: Date | null;
  lastFullAttempt: Date | null;
  hasSnapshotToday: boolean;
}

/** Що запустити за розкладом просто зараз. */
export function dueSync(s: ScheduleState): "full" | "partial" | null {
  const since = (at: Date | null) => (at ? s.now.getTime() - at.getTime() : Infinity);
  const snapshotAt = localTime(kyivDay(s.now), s.snapshotTime);
  // План дня знімаємо лише після свіжої синхронізації, інакше він буде вчорашнім.
  const snapshotDue = !s.hasSnapshotToday && s.now >= snapshotAt;
  const urgent = snapshotDue && (s.lastAttempt === null || s.lastAttempt < snapshotAt || since(s.lastAttempt) >= SNAPSHOT_RETRY);

  if (!urgent && since(s.lastAttempt) < SYNC_INTERVAL) return null;
  // Після невдалої повної звірки деякий час обходимося частковими, щоб дані не старіли.
  const fullDue = since(s.lastFullSuccess) >= FULL_INTERVAL && since(s.lastFullAttempt) >= FULL_RETRY;
  return fullDue ? "full" : "partial";
}

export function snapshotStatus(now: Date, snapshotTime: string): { day: string; due: boolean; late: boolean } {
  const day = kyivDay(now);
  const at = localTime(day, snapshotTime).getTime();
  return { day, due: now.getTime() >= at, late: now.getTime() - at > LATE_AFTER };
}
