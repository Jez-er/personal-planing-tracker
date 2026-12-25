import { z } from "zod";

// Перевіряємо лише те, без чого рядок не має сенсу. Невідомі поля лишаються в raw_payloads.
const text = z.string().nullish().transform((v) => v || null);
const instant = z.string().nullish().transform((value, ctx) => {
  if (!value) return null;
  const parsed = new Date(value.replace(/([+-]\d{2})(\d{2})$/, "$1:$2"));
  if (Number.isNaN(parsed.getTime())) {
    ctx.addIssue({ code: "custom", message: "Некоректна дата" });
    return z.NEVER;
  }
  return parsed;
});
const number = z.number().nullish().transform((v) => v ?? null);

export const preferenceSchema = z.object({ timeZone: text });
export const projectSchema = z.object({
  id: z.string(), name: z.string().nullish().transform((v) => v ?? ""), color: text,
  closed: z.boolean().nullish().transform((v) => v ?? false), groupId: text, kind: text, sortOrder: number,
});
export const groupSchema = z.object({ id: z.string(), name: z.string().nullish().transform((v) => v ?? ""), sortOrder: number });
export const columnSchema = z.object({
  id: z.string(), projectId: z.string(), name: z.string().nullish().transform((v) => v ?? ""), sortOrder: number,
});
export const tagSchema = z.object({ name: z.string(), label: text, parent: text, color: text });
export const taskSchema = z.object({
  id: z.string(),
  projectId: z.string(),
  parentId: text,
  columnId: text,
  title: z.string().nullish().transform((v) => v ?? ""),
  content: text,
  desc: text,
  kind: text,
  status: z.number().nullish().transform((v) => v ?? 0),
  priority: z.number().nullish().transform((v) => v ?? 0),
  startDate: instant,
  dueDate: instant,
  isAllDay: z.boolean().nullish().transform((v) => v ?? false),
  timeZone: text,
  completedTime: instant,
  createdTime: instant,
  modifiedTime: instant,
  repeatFlag: text,
  repeatFrom: z.union([z.string(), z.number()]).nullish().transform((v) => (v == null || v === "" ? null : String(v))),
  focusSummaries: z.array(z.unknown()).nullish().transform((v) => v ?? null),
  etag: text,
  tags: z.array(z.string()).nullish().transform((v) => [...new Set(v ?? [])]),
  items: z.array(z.object({
    id: z.string(), title: z.string().nullish().transform((v) => v ?? ""),
    status: z.number().nullish().transform((v) => v ?? 0), startDate: instant, completedTime: instant, sortOrder: number,
  })).nullish().transform((v) => v ?? []),
});
export const focusSchema = z.object({
  id: z.string(), type: z.number(), taskId: text, startTime: instant.pipe(z.date()), endTime: instant.pipe(z.date()),
  duration: number, pauseDuration: number, note: text, tasks: z.array(z.unknown()).nullish().transform((v) => v ?? null),
});
export const habitSchema = z.object({
  id: z.string(), name: z.string(), status: number, goal: number, unit: text, repeatRule: text, sectionId: text, archivedTime: instant,
});
export const habitSectionSchema = z.object({ id: z.string(), name: z.string() });
export const habitCheckinSchema = z.object({
  habitId: z.string(),
  checkins: z.array(z.object({ stamp: z.number(), value: number, goal: number, status: number })).nullish().transform((v) => v ?? []),
});

export type ParsedTask = z.output<typeof taskSchema>;
