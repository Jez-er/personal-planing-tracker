import type { Diagnostics } from "../db/schema.ts";
import type { Collected } from "./collect.ts";

/** Поля Task з розділу Definitions документації (перевірено 25.12.2026). */
const DOCUMENTED = new Set(
  ("id projectId title isAllDay completedTime content desc dueDate items priority reminders tags repeatFlag " +
    "repeatFrom sortOrder startDate status assigneeUsername timeZone kind parentId focusSummaries").split(" "),
);

/** Перші 8 hex-символів ObjectId — Unix-секунди створення. */
export function idTime(id: string): Date | null {
  return /^[0-9a-f]{24}$/i.test(id) ? new Date(parseInt(id.slice(0, 8), 16) * 1000) : null;
}

export function diagnose(data: Collected): Diagnostics {
  const tasks = [...data.tasks.values()];
  const fields = new Map<string, { types: Set<string>; filled: number }>();
  for (const { raw } of tasks) {
    for (const [name, value] of Object.entries(raw)) {
      const field = fields.get(name) ?? { types: new Set<string>(), filled: 0 };
      field.types.add(value === null ? "null" : Array.isArray(value) ? "array" : typeof value);
      if (value !== null && value !== "" && !(Array.isArray(value) && value.length === 0)) field.filled++;
      fields.set(name, field);
    }
  }

  const created = tasks.filter((t) => t.parsed.createdTime);
  const matches = (rows: typeof tasks): [number, number] => [
    rows.filter((t) => Math.abs((idTime(t.raw.id)?.getTime() ?? Infinity) - t.parsed.createdTime!.getTime()) <= 60_000).length,
    rows.length,
  ];
  const oldest = (field: "startDate" | "completedTime" | "createdTime") => {
    const times = tasks.flatMap((t) => t.parsed[field]?.getTime() ?? []);
    return times.length ? new Date(times.reduce((a, b) => Math.min(a, b))).toISOString() : null;
  };

  return {
    timeZone: data.timeZone,
    entities: [
      ["Списки", data.projects.length],
      ["з них архівовані", data.projects.filter((p) => p.closed).length],
      ["Групи списків", data.groups.length],
      ["Колонки", data.columns.length],
      ["Теги", data.tags.length],
      ["Задачі", tasks.length],
      ["відкриті", tasks.filter((t) => t.parsed.status === 0).length],
      ["завершені", tasks.filter((t) => t.parsed.status === 2).length],
      ["«не буду робити»", tasks.filter((t) => t.parsed.status === -1).length],
      ["на весь день", tasks.filter((t) => t.parsed.isAllDay).length],
      ["без дати", tasks.filter((t) => !t.parsed.startDate).length],
      ["з порожнім timeZone", tasks.filter((t) => !t.parsed.timeZone).length],
      ["повторювані", tasks.filter((t) => t.parsed.repeatFlag).length],
      ["Фокус-сесії", data.focus.length],
      ["Звички", data.habits.length],
    ],
    fields: [...fields].sort(([a], [b]) => a.localeCompare(b)).map(([name, f]) => ({
      name, types: [...f.types], filled: f.filled, documented: DOCUMENTED.has(name),
    })),
    created: {
      withCreated: created.length,
      withModified: tasks.filter((t) => t.parsed.modifiedTime).length,
      plain: matches(created.filter((t) => !t.parsed.repeatFlag)),
      recurring: matches(created.filter((t) => t.parsed.repeatFlag)),
    },
    onlyWithProjectIds: data.onlyWithProjectIds,
    conflictingIds: data.conflictingIds.size,
    oldest: { startDate: oldest("startDate"), completedTime: oldest("completedTime"), createdTime: oldest("createdTime") },
  };
}
