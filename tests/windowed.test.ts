import { expect, it } from "vitest";
import { fetchTasks } from "../src/ticktick/windowed.ts";
import { FakeTickTick, task } from "./fake-ticktick.ts";

const query = { path: "/open/v1/task/completed", from: new Date("2026-03-01T00:00:00Z"), to: new Date("2026-04-01T00:00:00Z") } as const;

function server(count: number, when: (i: number) => number, project: (i: number) => string) {
  const api = new FakeTickTick();
  api.tasks = Array.from({ length: count }, (_, i) =>
    task(`t${i}`, { status: 2, projectId: project(i), completedTime: new Date(when(i)).toISOString().replace("Z", "+0000") }));
  return api.client();
}
const sameMoment = () => Date.parse("2026-03-05T10:00:00Z");

it.each([199, 200, 201, 950])("повертає всі %i задач місяця попри ліміт 200", async (n) => {
  const rows = await fetchTasks(server(n, (i) => query.from.getTime() + i * 2_000_000, () => "a"), query, ["a"]);
  expect(new Set(rows.map((t) => t.id)).size).toBe(n);
  expect(rows).toHaveLength(n);
});

it("дробить за списками, коли все відмічено в одну мить", async () => {
  expect(await fetchTasks(server(450, sameMoment, (i) => `p${i % 3}`), query, ["p0", "p1", "p2"])).toHaveLength(450);
});

it("кидає помилку, а не губить дані, якщо поділити неможливо", async () => {
  await expect(fetchTasks(server(250, sameMoment, () => "a"), query, ["a"])).rejects.toThrow("Понад 200");
});
