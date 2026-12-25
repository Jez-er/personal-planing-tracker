import { z } from "zod";
import type { Db } from "./db/client.ts";
import { settings } from "./db/schema.ts";

const time = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/);

const fields = {
  activeStart: time.catch("07:00"),
  activeEnd: time.catch("23:00"),
  overloadHours: z.coerce.number().min(1).max(24).catch(10),
  snapshotTime: time.catch("04:00"),
};

/** Пошкоджене або відсутнє значення замінюється типовим. */
const stored = z.object(fields);
/** Форма: помилки показуємо, а не виправляємо мовчки. */
export const settingsFormSchema = z.object({
  activeStart: time, activeEnd: time, overloadHours: z.coerce.number().min(1).max(24), snapshotTime: time,
}).refine((s) => s.activeStart < s.activeEnd, "Кінець активного дня має бути пізніше за початок");

export async function readSettings(db: Db) {
  const rows = await db.select().from(settings);
  const value = stored.parse(Object.fromEntries(rows.map((r) => [r.key, r.value])));
  return value.activeStart < value.activeEnd ? value : { ...value, activeStart: "07:00", activeEnd: "23:00" };
}

export async function writeSettings(db: Db, values: Record<string, unknown>): Promise<void> {
  for (const [key, value] of Object.entries(values)) {
    await db.insert(settings).values({ key, value }).onConflictDoUpdate({ target: settings.key, set: { value } });
  }
}
