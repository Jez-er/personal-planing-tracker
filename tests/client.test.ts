import { describe, expect, it, vi } from "vitest";
import { createClient, ForbiddenRequestError } from "../src/ticktick/client.ts";

const json = (body: unknown, init?: ResponseInit) => new Response(JSON.stringify(body), init);

function setup(...responses: Response[]) {
  const fetch = vi.fn(async (_url: unknown, _init?: RequestInit) => responses.shift() ?? json([]));
  const sleep = vi.fn(async (_ms: number) => {});
  return { fetch, sleep, client: createClient({ token: "secret-token", fetch: fetch as never, sleep, pauseMs: 0 }) };
}

describe("білий список", () => {
  it.each([
    ["POST", "/open/v1/task"],
    ["POST", "/open/v1/project"],
    ["POST", "/open/v1/focus"],
    ["DELETE", "/open/v1/project/abc"],
    ["POST", "/open/v1/project/abc/task/def/complete"],
    ["GET", "/open/v1/project/../task/data"],
    ["GET", "/open/v1/project?x=1"],
    ["GET", "//evil.example/open/v1/project"],
  ])("блокує %s %s до звернення в мережу", async (method, path) => {
    const { client, fetch } = setup();
    await expect(client.request(method as "GET", path)).rejects.toThrow(ForbiddenRequestError);
    expect(fetch).not.toHaveBeenCalled();
  });

  it("пропускає читання через POST", async () => {
    const { client } = setup(json({ timeZone: "Europe/Kyiv" }));
    expect(await client.request("POST", "/open/v1/preference")).toEqual({ timeZone: "Europe/Kyiv" });
  });
});

describe("повторні спроби", () => {
  it("поважає Retry-After на 429", async () => {
    const { client, sleep } = setup(json({}, { status: 429, headers: { "retry-after": "7" } }), json([1]));
    expect(await client.request("GET", "/open/v1/tag")).toEqual([1]);
    expect(sleep).toHaveBeenCalledWith(7000);
  });

  it("збільшує затримку на 5xx", async () => {
    const { client, sleep } = setup(json({}, { status: 500 }), json({}, { status: 503 }), json([]));
    await client.request("GET", "/open/v1/tag");
    expect(sleep.mock.calls.map(([ms]) => ms).filter((ms) => ms > 0)).toEqual([1000, 2000]);
  });

  it("не повторює 401 і не показує токен", async () => {
    const { client, fetch } = setup(json({ error: "unauthorized" }, { status: 401 }));
    const error = await client.request("GET", "/open/v1/tag").catch((e: Error) => e);
    expect(String(error)).toContain("401");
    expect(String(error)).not.toContain("secret-token");
    expect(fetch).toHaveBeenCalledTimes(1);
  });
});
