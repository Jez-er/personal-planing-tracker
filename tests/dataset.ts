import type { Dataset, Sphere, Task } from "../src/metrics/model.ts";

/** Час за Києвом узимку: kyiv("2026-02-10 09:30"). */
export const kyiv = (local: string, offset = 2) => Date.parse(`${local.replace(" ", "T")}:00Z`) - offset * 3_600_000;

let counter = 0;
export function makeTask(over: Partial<Task> = {}): Task {
  const id = over.id ?? `t${++counter}`;
  return {
    id, title: `Задача ${id}`, content: null, projectId: "garden", projectName: "Сад", columnName: null, tags: [], status: 0, kind: "TEXT",
    start: null, due: null, isAllDay: false, allDayDate: null, completed: null, created: null, recurring: false, parentId: null,
    checklist: { done: 0, total: 0 }, missing: false, sphereId: 1, ...over,
  };
}
export const block = (from: string, to: string, over: Partial<Task> = {}) => makeTask({ start: kyiv(from), due: kyiv(to), ...over });

export function makeDataset(tasks: Task[], over: Partial<Dataset> = {}): Dataset {
  const spheres: Sphere[] = [
    { id: 1, name: "Сад", slot: 1, counted: true }, { id: 2, name: "Музика", slot: 2, counted: true }, { id: 9, name: "Не рахувати", slot: null, counted: false },
  ];
  return {
    tasks, byId: new Map(tasks.map((t) => [t.id, t])), spheres: new Map(spheres.map((s) => [s.id, s])), actuals: [], focus: [], snapshots: [], moves: [],
    settings: { activeStart: "07:00", activeEnd: "23:00", overloadHours: 10, snapshotTime: "04:00" }, journalSince: null, ...over,
  };
}
