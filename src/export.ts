import { blockMinutes } from "./metrics/blocks.ts";
import type { Dataset } from "./metrics/model.ts";
import { scheduledDay } from "./metrics/planning.ts";

const iso = (at: number | null) => (at === null ? null : new Date(at).toISOString());

/** Задачі зі сферою та підтвердженим фактом. */
export function exportTasks(ds: Dataset) {
  const actual = new Map<string, number>();
  for (const a of ds.actuals) if (a.taskId) actual.set(a.taskId, (actual.get(a.taskId) ?? 0) + a.minutes);
  return ds.tasks.map((t) => ({
    id: t.id, title: t.title, list: t.projectName, sphere: t.sphereId === null ? null : (ds.spheres.get(t.sphereId)?.name ?? null), tags: t.tags.join(", "), status: t.status,
    day: scheduledDay(t), start: iso(t.start), due: iso(t.due), all_day: t.isAllDay, planned_minutes: blockMinutes(t) || null, confirmed_minutes: actual.get(t.id) ?? null,
    created: iso(t.created), completed: iso(t.completed), recurring: t.recurring, missing: t.missing,
  }));
}

export function toCsv(rows: Array<Record<string, unknown>>): string {
  const head = Object.keys(rows[0] ?? {});
  const cell = (value: unknown) => {
    let text = value === null || value === undefined ? "" : String(value);
    // Excel виконує клітинки, що починаються з цих символів, як формули.
    if (typeof value === "string" && /^[=+\-@\t\r]/.test(text)) text = `'${text}`;
    return /[",\r\n]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text;
  };
  // BOM: без нього Excel неправильно читає кирилицю.
  return `\uFEFF${[head, ...rows.map((r) => head.map((h) => r[h]))].map((r) => r.map(cell).join(",")).join("\r\n")}\r\n`;
}
