"use server";

import { and, asc, eq } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import * as s from "../src/db/schema.ts";
import { periodStart } from "../src/metrics/goals.ts";
import { loadDataset } from "../src/queries/dataset.ts";
import { clearActual, confirmDay, setActual } from "../src/review.ts";
import { settingsFormSchema, writeSettings } from "../src/settings.ts";
import { sphereConfigSchema } from "../src/spheres/config.ts";
import { compileRule } from "../src/spheres/match.ts";
import { freeSlot, mergeSpheres } from "../src/spheres/store.ts";
import { kyivDay } from "../src/time/kyiv.ts";
import { isDay } from "../src/time/period.ts";
import { getDb } from "./db.ts";

export type ActionResult = { error?: string; message?: string } | null;

const id = z.coerce.number().int().positive();
const day = z.string().refine(isDay, "Некоректна дата");
const minutes = z.number().int().min(0).max(24 * 60);
const ruleSchema = z.object({ kind: z.enum(["title", "tag", "column", "list"]), value: z.string().trim().min(1, "Введи значення правила").max(100) });

/** Перевіряє дані, виконує дію й оновлює всі екрани: метрики залежать від будь-якої правки. */
async function run<T>(schema: z.ZodType<T>, input: unknown, action: (value: T) => Promise<ActionResult | void>): Promise<ActionResult> {
  const parsed = schema.safeParse(input instanceof FormData ? Object.fromEntries(input) : input);
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Некоректні дані" };
  const result = await action(parsed.data);
  revalidatePath("/", "layout");
  return result ?? null;
}

const isDuplicate = (error: unknown) => (error as { cause?: { code?: string } }).cause?.code === "23505";

// ── Синхронізація ────────────────────────────────────────────────────────────

/** Лише ставить запуск у чергу: виконує його worker, бо токен є тільки в нього. */
export async function requestSync(form: FormData): Promise<void> {
  const kind = form.get("kind") === "full" ? "full" : "partial";
  await getDb().insert(s.syncRuns).values({ kind, trigger: "manual", status: "queued", requestedAt: new Date() }).onConflictDoNothing();
  revalidatePath("/", "layout");
}

// ── Огляд дня ────────────────────────────────────────────────────────────────

export async function saveActual(input: { taskId: string; day: string; minutes: number | "plan" | null }): Promise<ActionResult> {
  return run(z.object({ taskId: z.string().min(1), day, minutes: z.union([minutes, z.literal("plan"), z.null()]) }), input, async (v) => {
    const db = getDb();
    await setActual(db, await loadDataset(db), v.taskId, v.day, v.minutes, new Date());
  });
}

export async function resetActual(input: { taskId: string; day: string }): Promise<ActionResult> {
  return run(z.object({ taskId: z.string().min(1), day }), input, async (v) => void (await clearActual(getDb(), v.taskId, v.day)));
}

export async function confirmAll(input: { day: string }): Promise<ActionResult> {
  return run(z.object({ day }), input, async (v) => {
    const db = getDb();
    await confirmDay(db, await loadDataset(db), v.day, new Date());
  });
}

export async function saveComment(input: { taskId: string; day: string; comment: string }): Promise<ActionResult> {
  return run(z.object({ taskId: z.string().min(1), day, comment: z.string().trim().max(500) }), input, async (v) => {
    await getDb().update(s.blockActuals).set({ comment: v.comment || null }).where(and(eq(s.blockActuals.taskId, v.taskId), eq(s.blockActuals.day, v.day)));
  });
}

export async function addUnplanned(_: ActionResult, form: FormData): Promise<ActionResult> {
  const schema = z.object({
    day: day.refine((d) => d <= kyivDay(new Date()), "Майбутній час не може бути фактом"),
    title: z.string().trim().min(1, "Введи назву заняття").max(200),
    minutes: z.coerce.number().int("Вкажи цілі хвилини").min(1, "Вкажи тривалість у хвилинах").max(1440, "У добі лише 1440 хвилин"),
    sphereId: z.union([z.literal("").transform(() => null), id]),
  });
  return run(schema, form, async (v) => void (await getDb().insert(s.blockActuals).values({ ...v, state: "unplanned", updatedAt: new Date() })));
}

export async function removeUnplanned(input: { id: number }): Promise<ActionResult> {
  return run(z.object({ id }), input, async (v) => void (await getDb().delete(s.blockActuals).where(and(eq(s.blockActuals.id, v.id), eq(s.blockActuals.state, "unplanned")))));
}

// ── Сфери й правила ──────────────────────────────────────────────────────────

export async function addSphere(_: ActionResult, form: FormData): Promise<ActionResult> {
  return run(z.object({ name: z.string().trim().min(1, "Введи назву сфери").max(60) }), form, async ({ name }) => {
    const db = getDb();
    const existing = await db.select().from(s.spheres);
    const slot = freeSlot(existing);
    const added = await db.insert(s.spheres).values({ name, slot, position: Math.max(-1, ...existing.map((x) => x.position)) + 1 }).onConflictDoNothing().returning();
    if (!added.length) return { error: "Така сфера вже є" };
    return slot ? null : { message: "Сферу додано сірою: більше восьми кольорів надійно не розрізнити." };
  });
}

export async function updateSphere(_: ActionResult, form: FormData): Promise<ActionResult> {
  return run(z.object({ id, name: z.string().trim().min(1, "Введи назву сфери").max(60), counted: z.literal("on").optional() }), form, async (v) => {
    const db = getDb();
    const all = await db.select().from(s.spheres);
    const current = all.find((x) => x.id === v.id);
    if (!current) return { error: "Сферу вже видалено" };
    const counted = v.counted === "on";
    try {
      await db.update(s.spheres).set({ name: v.name, counted, slot: counted ? (current.slot ?? freeSlot(all)) : null }).where(eq(s.spheres.id, v.id));
    } catch (error) {
      if (isDuplicate(error)) return { error: "Така сфера вже є" };
      throw error;
    }
    return { message: "Збережено" };
  });
}

export async function deleteSphere(_: ActionResult, form: FormData): Promise<ActionResult> {
  return run(z.object({ id }), form, async (v) => {
    const db = getDb();
    const used = await db.select().from(s.goalVersions).where(and(eq(s.goalVersions.scope, "sphere"), eq(s.goalVersions.scopeValue, String(v.id))));
    // Інакше минулі періоди цілі втратили б свої години.
    if (used.length) return { error: "До сфери прив'язана ціль. Її історія зникла б разом зі сферою." };
    await db.delete(s.spheres).where(eq(s.spheres.id, v.id));
  });
}

export async function addRule(_: ActionResult, form: FormData): Promise<ActionResult> {
  return run(ruleSchema.extend({ sphereId: id }), form, async (v) => {
    const db = getDb();
    const rules = await db.select().from(s.sphereRules);
    const twin = rules.find((r) => r.kind === v.kind && r.value.toLocaleLowerCase("uk") === v.value.toLocaleLowerCase("uk"));
    if (twin) return { error: "Таке правило вже є" };
    await db.insert(s.sphereRules).values({ ...v, position: Math.max(-1, ...rules.map((r) => r.position)) + 1 });
  });
}

export async function deleteRule(_: ActionResult, form: FormData): Promise<ActionResult> {
  return run(z.object({ id }), form, async (v) => void (await getDb().delete(s.sphereRules).where(eq(s.sphereRules.id, v.id))));
}

/** Міняє правило місцями з попереднім того ж виду: у межах виду перше збігання перемагає. */
export async function raiseRule(_: ActionResult, form: FormData): Promise<ActionResult> {
  return run(z.object({ id }), form, async (v) => {
    await getDb().transaction(async (tx) => {
      const rules = await tx.select().from(s.sphereRules).orderBy(asc(s.sphereRules.position), asc(s.sphereRules.id));
      const rule = rules.find((r) => r.id === v.id);
      const above = rules.filter((r) => r.kind === rule?.kind).findLast((_r, i, same) => same[i + 1]?.id === v.id);
      if (!rule || !above) return;
      await tx.update(s.sphereRules).set({ position: above.position }).where(eq(s.sphereRules.id, rule.id));
      await tx.update(s.sphereRules).set({ position: rule.position }).where(eq(s.sphereRules.id, above.id));
    });
  });
}

/** Скільки задач відповідає правилу, ще до його збереження. */
export async function previewRule(input: { kind: string; value: string }): Promise<number | null> {
  const parsed = ruleSchema.safeParse(input);
  if (!parsed.success) return null;
  const test = compileRule(parsed.data);
  return (await loadDataset(getDb())).tasks.filter((t) => !t.missing && test(t)).length;
}

export async function assignSphere(_: ActionResult, form: FormData): Promise<ActionResult> {
  return run(z.object({ taskId: z.string().min(1), sphereId: z.union([z.literal("").transform(() => null), id]) }), form, async (v) => {
    const db = getDb();
    if (v.sphereId === null) await db.delete(s.sphereAssignments).where(eq(s.sphereAssignments.taskId, v.taskId));
    else {
      await db.insert(s.sphereAssignments).values({ taskId: v.taskId, sphereId: v.sphereId })
        .onConflictDoUpdate({ target: s.sphereAssignments.taskId, set: { sphereId: v.sphereId } });
    }
  });
}

export async function importSpheres(_: ActionResult, form: FormData): Promise<ActionResult> {
  const file = form.get("file");
  if (!(file instanceof File) || file.size === 0) return { error: "Вибери файл" };
  if (file.size > 200_000) return { error: "Файл завеликий для правил сфер" };
  let json: unknown;
  try {
    json = JSON.parse(await file.text());
  } catch {
    return { error: "Це не файл JSON" };
  }
  const config = sphereConfigSchema.safeParse(json);
  if (!config.success) return { error: "Файл має іншу структуру. Візьми за зразок експорт правил." };
  const added = await mergeSpheres(getDb(), config.data);
  revalidatePath("/", "layout");
  return { message: `Додано сфер: ${added.spheres}, правил: ${added.rules}. Наявні не змінено.` };
}

// ── Цілі ─────────────────────────────────────────────────────────────────────

const conditions = z.object({
  type: z.enum(["min_hours", "max_hours", "completed_count", "completion_rate"]),
  target: z.coerce.number({ error: "Вкажи число" }).positive("Ціль має бути більшою за нуль").max(1000),
  scope: z.string().transform((v, ctx) => {
    const match = /^(all|sphere|list|tag)(?::(.+))?$/s.exec(v);
    if (!match || (match[1] !== "all" && !match[2])) {
      ctx.addIssue({ code: "custom", message: "Вибери, до чого належить ціль" });
      return z.NEVER;
    }
    return { scope: match[1] as "all" | "sphere" | "list" | "tag", scopeValue: match[1] === "all" ? null : match[2]! };
  }),
}).refine((v) => v.type !== "completion_rate" || v.target <= 100, "Виконання плану не може перевищувати 100 %");
const name = z.string().trim().min(1, "Введи назву цілі").max(100);

export async function createGoal(_: ActionResult, form: FormData): Promise<ActionResult> {
  return run(z.intersection(z.object({ name, period: z.enum(["week", "month"]), since: day }), conditions), form, async (v) => {
    await getDb().transaction(async (tx) => {
      const [goal] = await tx.insert(s.goals).values({ name: v.name, period: v.period }).returning();
      await tx.insert(s.goalVersions).values({ goalId: goal!.id, effectiveFrom: periodStart(v.period, v.since), type: v.type, target: v.target, ...v.scope });
    });
    return { message: "Ціль додано" };
  });
}

export async function updateGoal(_: ActionResult, form: FormData): Promise<ActionResult> {
  return run(z.intersection(z.object({ id, name }), conditions), form, async (v) => {
    const db = getDb();
    const [goal] = await db.select().from(s.goals).where(eq(s.goals.id, v.id));
    if (!goal) return { error: "Ціль уже видалено" };
    const version = { type: v.type, target: v.target, ...v.scope };
    await db.transaction(async (tx) => {
      await tx.update(s.goals).set({ name: v.name }).where(eq(s.goals.id, v.id));
      await tx.insert(s.goalVersions).values({ goalId: v.id, effectiveFrom: periodStart(goal.period, kyivDay(new Date())), ...version })
        .onConflictDoUpdate({ target: [s.goalVersions.goalId, s.goalVersions.effectiveFrom], set: version });
    });
    return { message: "Збережено. Минулі періоди не змінилися." };
  });
}

export async function archiveGoal(_: ActionResult, form: FormData): Promise<ActionResult> {
  return run(z.object({ id, restore: z.string().optional() }), form, async (v) =>
    void (await getDb().update(s.goals).set({ archivedOn: v.restore ? null : kyivDay(new Date()) }).where(eq(s.goals.id, v.id))));
}

// ── Налаштування ─────────────────────────────────────────────────────────────

export async function saveSettings(_: ActionResult, form: FormData): Promise<ActionResult> {
  return run(settingsFormSchema, form, async (v) => {
    await writeSettings(getDb(), v);
    return { message: "Збережено" };
  });
}

export async function goToDay(form: FormData): Promise<void> {
  const value = form.get("d");
  redirect(isDay(value) ? `/day?d=${value}` : "/day");
}
