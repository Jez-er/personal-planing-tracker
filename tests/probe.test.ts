import { describe, expect, it } from "vitest";
import { createClient } from "../src/ticktick/client.ts";
import { runProbe } from "../src/ticktick/probe.ts";
import { fetchTasks, type RawTask } from "../src/ticktick/windowed.ts";

const id = (ms: number, n: number) => Math.floor(ms / 1000).toString(16).padStart(8, "0") + n.toString(16).padStart(16, "0");
const at = (iso: string) => iso.replace("Z", ".000+0000");
const ms = (s: string) => Date.parse(s.replace("+0000", "Z"));

/** Вигаданий сервер, який поводиться за документацією: не більше 200 задач, межі включно. */
function fakeServer(tasks: RawTask[], projects: Array<Record<string, unknown>> = [], hideClosed = false) {
  const closed = new Set(projects.filter((p) => p.closed).map((p) => p.id));
  const fetch = async (input: URL, init: RequestInit) => {
    const path = input.pathname.replace("/open/v1", "");
    const body = init.body ? JSON.parse(String(init.body)) : {};
    const reply = (value: unknown) => new Response(JSON.stringify(value));
    if (path === "/preference") return reply({ timeZone: "Europe/Kyiv" });
    if (path === "/project") return reply(projects);
    const data = /^\/project\/(\w+)\/data$/.exec(path);
    if (data) return reply({ tasks: tasks.filter((t) => t.projectId === data[1] && t.status === 0) });
    if (!path.startsWith("/task/")) return reply([]);
    const field = path === "/task/completed" ? "completedTime" : "startDate";
    return reply(
      tasks
        .filter((t) => (path === "/task/completed" ? t.status === 2 : body.status.includes(t.status)))
        .filter((t) => typeof t[field] === "string" && ms(t[field]) >= ms(body.startDate) && ms(t[field]) <= ms(body.endDate))
        .filter((t) => (body.projectIds ? body.projectIds.includes(t.projectId) : !(hideClosed && closed.has(t.projectId))))
        .slice(0, 200),
    );
  };
  return createClient({ token: "t", fetch: fetch as never, sleep: async () => {} });
}

describe("ліміт 200", () => {
  const query = { path: "/open/v1/task/completed", from: new Date("2026-03-01T00:00:00Z"), to: new Date("2026-04-01T00:00:00Z") } as const;
  const make = (n: number, when: (i: number) => string, project: (i: number) => string) =>
    Array.from({ length: n }, (_, i): RawTask => ({ id: `t${i}`, status: 2, projectId: project(i), completedTime: when(i) }));

  it.each([199, 200, 201, 950])("повертає всі %i задач місяця", async (n) => {
    const tasks = make(n, (i) => at(new Date(query.from.getTime() + i * 2_000_000).toISOString().replace(".000", "")), () => "a");
    expect(new Set((await fetchTasks(fakeServer(tasks), query, ["a"])).map((t) => t.id)).size).toBe(n);
  });

  it("дробить за списками, коли всі задачі відмічено в одну мить", async () => {
    const tasks = make(450, () => at("2026-03-05T10:00:00Z"), (i) => `p${i % 3}`);
    expect(await fetchTasks(fakeServer(tasks), query, ["p0", "p1", "p2"])).toHaveLength(450);
  });

  it("кидає помилку, якщо поділити неможливо", async () => {
    const tasks = make(250, () => at("2026-03-05T10:00:00Z"), () => "a");
    await expect(fetchTasks(fakeServer(tasks), query, ["a"])).rejects.toThrow("Понад 200");
  });
});

it("звіт розвідки рахує агрегати й не містить назв", async () => {
  const created = Date.parse("2026-12-10T08:00:00Z");
  const task = (n: number, over: Partial<RawTask>): RawTask => ({
    id: id(created, n), title: "СЕКРЕТНА назва", projectId: "work", status: 2, isAllDay: false,
    createdTime: at("2026-12-10T08:00:00Z"), completedTime: at("2026-12-21T09:00:00Z"), ...over,
  });
  const tasks = [
    task(1, { startDate: at("2026-12-13T22:00:00Z"), dueDate: at("2026-12-13T23:00:00Z") }), // понеділок 00:00 за Києвом
    task(2, { startDate: at("2026-12-20T22:00:00Z"), dueDate: at("2026-12-20T23:00:00Z") }), // вже наступний тиждень
    task(3, { startDate: at("2026-12-15T00:00:00Z"), dueDate: at("2026-12-16T00:00:00Z"), isAllDay: true }),
    task(4, { projectId: "old" }),
    task(5, { status: 0, completedTime: undefined }),
  ];
  const projects = [{ id: "work", name: "ТАЄМНИЙ список", closed: false }, { id: "old", name: "Архів", closed: true }];
  const { report, control } = await runProbe(fakeServer(tasks, projects, true), new Date("2026-12-25T12:00:00Z"));

  expect(control).toEqual([{ list: "ТАЄМНИЙ список", blocks: 1, minutes: 60 }]);
  expect(report).not.toMatch(/СЕКРЕТНА|ТАЄМНИЙ|Архів/);
  expect(report).toContain("`createdTime` є у 5 із 5 задач");
  expect(report).toContain("архівованих списків | 1 | 1 |");
  expect(report).toContain("| `createdTime` | string | 5 із 5 | **ні** |");
  expect(report).toContain("Немає.");
});
