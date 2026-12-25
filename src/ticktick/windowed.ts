import type { TickTickClient } from "./client.ts";

export const PAGE_LIMIT = 200;
const DAY_MS = 86_400_000;

export type RawTask = Record<string, unknown> & { id: string };

export interface TaskQuery {
  path: "/open/v1/task/completed" | "/open/v1/task/filter";
  from: Date;
  to: Date;
  projectIds?: string[];
  status?: number[];
}

/** Формат дат із документації: 2026-03-01T00:58:20.000+0000 */
export function formatApiDate(date: Date): string {
  return date.toISOString().replace("Z", "+0000");
}

/**
 * Забирає всі задачі періоду попри ліміт 200 без пагінації.
 * Повна відповідь означає, що частину могло бути відрізано: ділимо період навпіл,
 * а в межах доби дробимо за списками. Якщо й це не допомогло, кидаємо помилку,
 * щоб не втратити дані мовчки. Сусідні вікна мають спільну межу, тому
 * результат дедуплікується за id.
 */
export async function fetchTasks(
  client: Pick<TickTickClient, "request">,
  query: TaskQuery,
  allProjectIds: string[],
): Promise<RawTask[]> {
  const body = {
    startDate: formatApiDate(query.from),
    endDate: formatApiDate(query.to),
    ...(query.projectIds ? { projectIds: query.projectIds } : {}),
    ...(query.status ? { status: query.status } : {}),
  };
  const rows = ((await client.request("POST", query.path, { body })) ?? []) as RawTask[];
  if (rows.length < PAGE_LIMIT) return rows;

  const span = query.to.getTime() - query.from.getTime();
  const scope = query.projectIds ?? allProjectIds;
  const parts: TaskQuery[] = [];

  if (span > DAY_MS || (scope.length <= 1 && span > 1000)) {
    const middle = new Date(query.from.getTime() + Math.floor(span / 2));
    parts.push({ ...query, to: middle }, { ...query, from: middle });
  } else if (scope.length > 1) {
    parts.push(...scope.map((id) => ({ ...query, projectIds: [id] })));
  } else {
    throw new Error(`Понад ${PAGE_LIMIT} задач за одну секунду в одному списку: ${body.startDate}`);
  }

  // Початкові рядки теж лишаємо: у них можуть бути задачі зі списку, якого немає в scope.
  const byId = new Map(rows.map((task) => [task.id, task]));
  for (const part of parts) {
    for (const task of await fetchTasks(client, part, allProjectIds)) byId.set(task.id, task);
  }
  return [...byId.values()];
}
