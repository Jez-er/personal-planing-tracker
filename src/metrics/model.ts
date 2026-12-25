/** Дані, з яких рахуються всі метрики. Час — мілісекунди UTC, день — YYYY-MM-DD за Києвом. */

export interface Task {
  id: string;
  title: string;
  content: string | null;
  projectId: string;
  projectName: string;
  columnName: string | null;
  tags: string[];
  status: number;
  kind: string | null;
  start: number | null;
  due: number | null;
  isAllDay: boolean;
  allDayDate: string | null;
  completed: number | null;
  created: number | null;
  recurring: boolean;
  parentId: string | null;
  checklist: { done: number; total: number };
  missing: boolean;
  sphereId: number | null;
}

export interface Sphere {
  id: number;
  name: string;
  /** Номер кольору 1–8; без номера сфера сіра. */
  slot: number | null;
  /** false — «Не рахувати»: такі задачі не входять у жодну метрику. */
  counted: boolean;
}

export type ActualState = "as_planned" | "adjusted" | "skipped" | "unplanned";

export interface Actual {
  id: number;
  taskId: string | null;
  day: string;
  minutes: number;
  plannedMinutes: number | null;
  state: ActualState;
  title: string | null;
  sphereId: number | null;
  comment: string | null;
}

export interface FocusSession {
  id: string;
  type: number;
  taskId: string | null;
  start: number;
  end: number;
  pauseSeconds: number;
  segments: Array<{ taskId: string; start: number; end: number }>;
}

export interface Snapshot {
  day: string;
  late: boolean;
  items: Array<{ taskId: string; title: string; projectId: string; status: number; start: number | null; isAllDay: boolean }>;
}

export interface Move {
  taskId: string;
  from: number | null;
  to: number | null;
  recurring: boolean;
  noticedAt: number;
}

export interface Settings {
  activeStart: string;
  activeEnd: string;
  overloadHours: number;
  snapshotTime: string;
}

export interface Dataset {
  tasks: Task[];
  byId: Map<string, Task>;
  spheres: Map<number, Sphere>;
  actuals: Actual[];
  focus: FocusSession[];
  snapshots: Snapshot[];
  moves: Move[];
  settings: Settings;
  /** З якого дня застосунок веде журнал змін. */
  journalSince: string | null;
}

/** Дні [from, to). */
export interface Range {
  from: string;
  to: string;
}

/** Рядок, з якого складається число: саме їх показує екран деталізації. */
export interface Ref {
  taskId: string | null;
  title: string;
  sphereId: number | null;
  day?: string | undefined;
  minutes?: number | undefined;
  note?: string | undefined;
}

/** Менше записів — «замало даних» замість відсотка чи медіани. */
export const MIN_RECORDS = 5;

export const isCounted = (ds: Dataset, sphereId: number | null) => sphereId === null || (ds.spheres.get(sphereId)?.counted ?? true);

/** Нотатки, зниклі задачі та сфера «Не рахувати» в метрики не входять. */
export const countedTasks = (ds: Dataset): Task[] =>
  ds.tasks.filter((t) => !t.missing && t.kind !== "NOTE" && isCounted(ds, t.sphereId));

export const toRef = (task: Task, extra: Partial<Ref> = {}): Ref => ({ taskId: task.id, title: task.title, sphereId: task.sphereId, ...extra });

export interface Ratio {
  part: number;
  of: number;
  /** null, якщо записів замало. */
  value: number | null;
}

export const ratio = (part: number, of: number, records = of): Ratio => ({
  part, of, value: of > 0 && records >= MIN_RECORDS ? part / of : null,
});

export function median(values: number[]): number | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const middle = sorted.length >> 1;
  return sorted.length % 2 ? sorted[middle]! : (sorted[middle - 1]! + sorted[middle]!) / 2;
}

export const reliableMedian = (values: number[]) => (values.length >= MIN_RECORDS ? median(values) : null);
export const sum = (values: number[]) => values.reduce((a, b) => a + b, 0);

export function groupBy<T, K>(rows: T[], key: (row: T) => K): Map<K, T[]> {
  const out = new Map<K, T[]>();
  for (const row of rows) {
    const k = key(row);
    const group = out.get(k);
    if (group) group.push(row);
    else out.set(k, [row]);
  }
  return out;
}
