import { asc, count, eq, max } from "drizzle-orm";
import type { Db } from "../db/client.ts";
import { settings, sphereRules, spheres } from "../db/schema.ts";
import { DEFAULT_SPHERES, sphereConfigSchema, type SphereConfig } from "./config.ts";
import type { RuleKind } from "./match.ts";

const KINDS = [["titles", "title"], ["tags", "tag"], ["columns", "column"], ["lists", "list"]] as const;
const COLORS = 8;

/** Стартові сфери створюються один раз: якщо їх видалити, вони не повернуться. */
export async function ensureDefaultSpheres(db: Db): Promise<void> {
  await db.transaction(async (tx) => {
    const marked = await tx.insert(settings).values({ key: "spheresSeeded", value: true }).onConflictDoNothing().returning();
    if (marked.length === 0) return;
    const [existing] = await tx.select({ n: count() }).from(spheres);
    if (existing!.n === 0) await mergeSpheres(tx as unknown as Db, DEFAULT_SPHERES);
  });
}

/** Додає сфери й правила, яких ще немає. Наявні сфери, кольори та правила не чіпає. */
export async function mergeSpheres(db: Db, input: SphereConfig): Promise<{ spheres: number; rules: number }> {
  const config = sphereConfigSchema.parse(input);
  return db.transaction(async (tx) => {
    const added = { spheres: 0, rules: 0 };
    const existing = await tx.select().from(spheres);
    for (const item of config.spheres) {
      let sphere = existing.find((s) => same(s.name, item.name));
      if (!sphere) {
        [sphere] = await tx.insert(spheres).values({
          name: item.name, counted: item.counted, position: existing.length, slot: item.counted ? freeSlot(existing) : null,
        }).returning();
        existing.push(sphere!);
        added.spheres++;
      }
      const rules = await tx.select().from(sphereRules).where(eq(sphereRules.sphereId, sphere!.id));
      const [last] = await tx.select({ position: max(sphereRules.position) }).from(sphereRules);
      let position = (last!.position ?? -1) + 1;
      for (const [key, kind] of KINDS) {
        for (const value of item[key]) {
          if (rules.some((r) => r.kind === kind && same(r.value, value))) continue;
          const [rule] = await tx.insert(sphereRules).values({ sphereId: sphere!.id, kind, value, position: position++ }).returning();
          rules.push(rule!);
          added.rules++;
        }
      }
    }
    return added;
  });
}

export async function exportSpheres(db: Db): Promise<SphereConfig> {
  const rules = await db.select().from(sphereRules).orderBy(asc(sphereRules.position));
  const values = (sphereId: number, kind: RuleKind) => rules.filter((r) => r.sphereId === sphereId && r.kind === kind).map((r) => r.value);
  return {
    spheres: (await db.select().from(spheres).orderBy(asc(spheres.position))).map((s) => ({
      name: s.name, counted: s.counted, ...Object.fromEntries(KINDS.map(([key, kind]) => [key, values(s.id, kind)])),
    })),
  };
}

/** Перший вільний колір. Дев'ята сфера буде сірою: більше кольорів надійно не розрізнити. */
export function freeSlot(existing: Array<{ slot: number | null }>): number | null {
  const used = new Set(existing.map((s) => s.slot));
  return Array.from({ length: COLORS }, (_, i) => i + 1).find((slot) => !used.has(slot)) ?? null;
}

const same = (a: string, b: string) => a.trim().toLocaleLowerCase("uk") === b.trim().toLocaleLowerCase("uk");
