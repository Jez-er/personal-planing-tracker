import { createClient } from "../src/ticktick/client.ts";
import type { RawTask } from "../src/ticktick/windowed.ts";

const ms = (value: unknown) => Date.parse(String(value).replace("+0000", "Z"));

/** Дата у форматі API: at("2026-03-02 09:30") → 2026-03-02T09:30:00.000+0000 (UTC). */
export const at = (utc: string) => `${utc.replace(" ", "T")}:00.000+0000`;

export const task = (id: string, over: Record<string, unknown> = {}): RawTask => ({
  id, projectId: "garden", title: `Задача ${id}`, status: 0, priority: 0, isAllDay: false, timeZone: "Europe/Kyiv", ...over,
});

/** Вигаданий сервер, який поводиться за документацією: до 200 задач, межі періоду включно. */
export class FakeTickTick {
  tasks: RawTask[] = [];
  projects: Array<Record<string, unknown>> = [{ id: "garden", name: "Сад" }, { id: "attic", name: "Горище", closed: true }];
  extra: Record<string, unknown> = {};
  /** Без projectIds не віддавати задачі архівованих списків. */
  hideClosed = false;
  /** Шлях → код помилки. */
  failures: Record<string, number> = {};
  calls: string[] = [];

  client = () => createClient({ token: "test-token", fetch: this.fetch as never, sleep: async () => {} });

  private fetch = async (url: URL, init: RequestInit): Promise<Response> => {
    const path = url.pathname.replace("/open/v1", "");
    this.calls.push(path + url.search);
    if (this.failures[path]) return new Response("{}", { status: this.failures[path] });
    return new Response(JSON.stringify(this.reply(path, init.body ? JSON.parse(String(init.body)) : {})));
  };

  private reply(path: string, body: Record<string, any>): unknown {
    if (path in this.extra) return this.extra[path];
    if (path === "/preference") return { timeZone: "Europe/Kyiv" };
    if (path === "/project") return this.projects;
    const data = /^\/project\/(\w+)\/data$/.exec(path);
    if (data) return { tasks: this.tasks.filter((t) => t.projectId === data[1] && t.status === 0) };
    if (!path.startsWith("/task/")) return [];
    const closed = new Set(this.projects.filter((p) => p.closed).map((p) => p.id));
    const field = path === "/task/completed" ? "completedTime" : "startDate";
    return this.tasks
      .filter((t) => (path === "/task/completed" ? t.status === 2 : body.status.includes(t.status)))
      .filter((t) => t[field] && ms(t[field]) >= ms(body.startDate) && ms(t[field]) <= ms(body.endDate))
      .filter((t) => (body.projectIds ? body.projectIds.includes(t.projectId) : !(this.hideClosed && closed.has(t.projectId))))
      .slice(0, 200);
  }
}
