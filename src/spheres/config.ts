import { z } from "zod";

/** Файл сфер для імпорту та експорту. Порядок правил має значення. */
export const sphereConfigSchema = z.object({
  spheres: z.array(z.object({
    name: z.string().trim().min(1).max(60),
    counted: z.boolean().default(true),
    titles: z.array(z.string().trim().min(1).max(100)).default([]),
    tags: z.array(z.string().trim().min(1).max(100)).default([]),
    columns: z.array(z.string().trim().min(1).max(100)).default([]),
    lists: z.array(z.string().trim().min(1).max(100)).default([]),
  })).min(1).max(40),
});

export type SphereConfig = z.input<typeof sphereConfigSchema>;

/** Стартовий набір без назв чиїхось списків: їх додають в інтерфейсі або імпортом файлу. */
export const DEFAULT_SPHERES: SphereConfig = {
  spheres: [
    { name: "Коледж", titles: ["екзамен*", "іспит*", "залік*"] },
    { name: "Самоосвіта", titles: ["ПДР"] },
    { name: "Проєкти" },
    { name: "Кар'єра", titles: ["співбесід*", "резюме"] },
    { name: "Побут", titles: ["обід*", "прибиран*", "готовк*", "магазин*"] },
    { name: "Дорога", titles: ["доїхати", "поїздк*"] },
    { name: "Відпочинок і події" },
    { name: "Спорт" },
    { name: "Не рахувати", counted: false },
  ],
};
