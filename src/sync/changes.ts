import type { ParsedTask } from "../ticktick/schemas.ts";

export const TRACKED = ["startDate", "dueDate", "status", "projectId", "priority", "title"] as const;

type Tracked = Pick<ParsedTask, (typeof TRACKED)[number]>;

export interface Change {
  field: (typeof TRACKED)[number];
  oldValue: string | null;
  newValue: string | null;
}

/** Дати порівнюються як моменти часу, тож інший запис того самого часу не вважається зміною. */
export function diffTask(before: Tracked, after: Tracked): Change[] {
  return TRACKED.flatMap((field) => {
    const oldValue = serialize(before[field]);
    const newValue = serialize(after[field]);
    return oldValue === newValue ? [] : [{ field, oldValue, newValue }];
  });
}

function serialize(value: string | number | Date | null): string | null {
  if (value === null) return null;
  return value instanceof Date ? value.toISOString() : String(value);
}
