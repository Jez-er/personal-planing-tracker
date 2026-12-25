import { and, eq, gt, gte, lt, or } from "drizzle-orm";
import type { Db } from "../db/client.ts";
import { dayPlanItems, dayPlanSnapshots, tasks } from "../db/schema.ts";
import { dayBounds } from "../time/kyiv.ts";
import { snapshotStatus } from "../worker/schedule.ts";

/**
 * Зберігає ранковий план дня, якщо вже час і знімка ще немає.
 * Беремо лише задачі, які бачила остання синхронізація: видалені могли лишитися
 * в базі до наступної повної звірки.
 */
export async function takeSnapshotIfDue(db: Db, now: Date, snapshotTime: string, syncedAt: Date): Promise<boolean> {
  const { day, due, late } = snapshotStatus(now, snapshotTime);
  if (!due) return false;
  const { start, end } = dayBounds(day);

  return db.transaction(async (tx) => {
    const created = await tx.insert(dayPlanSnapshots).values({ day, takenAt: now, late }).onConflictDoNothing().returning();
    if (created.length === 0) return false;
    const plan = await tx.select().from(tasks).where(and(
      eq(tasks.lastSeenAt, syncedAt),
      or(
        // Блоки з годинами, зокрема ті, що почалися вчора й тривають після півночі.
        and(eq(tasks.isAllDay, false), lt(tasks.startDate, end), or(gte(tasks.startDate, start), gt(tasks.dueDate, start))),
        and(eq(tasks.isAllDay, true), or(eq(tasks.allDayDate, day), and(lt(tasks.startDate, start), gte(tasks.dueDate, end)))),
      ),
    ));
    if (plan.length) {
      await tx.insert(dayPlanItems).values(plan.map((t) => ({
        day, taskId: t.id, title: t.title, projectId: t.projectId, status: t.status,
        startDate: t.startDate, dueDate: t.dueDate, isAllDay: t.isAllDay,
      })));
    }
    return true;
  });
}
