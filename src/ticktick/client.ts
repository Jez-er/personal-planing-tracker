/** Клієнт TickTick Open API, який уміє лише читати. */

const BASE_URL = "https://api.ticktick.com";

// Токен дає доступ і на запис, тому дозволено тільки те, що перелічено тут.
// Частина запитів на читання використовує POST.
const ALLOWED: ReadonlyArray<readonly [method: string, path: RegExp]> = [
  ["POST", /^\/open\/v1\/preference$/],
  ["GET", /^\/open\/v1\/project$/],
  ["GET", /^\/open\/v1\/project\/group$/],
  ["GET", /^\/open\/v1\/project\/[A-Za-z0-9]+\/column$/],
  ["GET", /^\/open\/v1\/project\/[A-Za-z0-9]+\/data$/],
  ["POST", /^\/open\/v1\/task\/completed$/],
  ["POST", /^\/open\/v1\/task\/filter$/],
  ["GET", /^\/open\/v1\/tag$/],
  ["GET", /^\/open\/v1\/focus$/],
  ["GET", /^\/open\/v1\/habit$/],
  ["GET", /^\/open\/v1\/habit\/sections$/],
  ["GET", /^\/open\/v1\/habit\/checkins$/],
];

export class ForbiddenRequestError extends Error {}

export class ApiError extends Error {
  readonly status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

export function assertAllowed(method: string, path: string): void {
  if (!ALLOWED.some(([m, re]) => m === method && re.test(path))) {
    throw new ForbiddenRequestError(`Запит поза білим списком: ${method} ${path}`);
  }
}

export interface ClientOptions {
  token: string;
  fetch?: typeof globalThis.fetch;
  sleep?: (ms: number) => Promise<void>;
  pauseMs?: number;
  maxRetries?: number;
}

export interface RequestOptions {
  query?: Record<string, string | number>;
  body?: unknown;
}

export type TickTickClient = ReturnType<typeof createClient>;

export function createClient(options: ClientOptions) {
  const doFetch = options.fetch ?? globalThis.fetch;
  const sleep = options.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));
  const pauseMs = options.pauseMs ?? 250;
  const maxRetries = options.maxRetries ?? 5;
  let requests = 0;

  async function request(method: "GET" | "POST", path: string, opts: RequestOptions = {}): Promise<unknown> {
    assertAllowed(method, path);
    const url = new URL(path, BASE_URL);
    for (const [key, value] of Object.entries(opts.query ?? {})) url.searchParams.set(key, String(value));

    for (let attempt = 0; ; attempt++) {
      await sleep(pauseMs);
      requests++;
      let response: Response;
      let text: string;
      try {
        response = await doFetch(url, {
          method,
          redirect: "error", // не пересилати токен на іншу адресу
          signal: AbortSignal.timeout(30_000),
          headers: {
            Authorization: `Bearer ${options.token}`,
            ...(opts.body === undefined ? {} : { "Content-Type": "application/json" }),
          },
          ...(opts.body === undefined ? {} : { body: JSON.stringify(opts.body) }),
        });
        text = await response.text();
      } catch (error) {
        if (attempt >= maxRetries) throw new Error(`Мережева помилка: ${method} ${path}`, { cause: error });
        await sleep(backoffMs(attempt));
        continue;
      }

      if (response.ok) return text === "" ? null : (JSON.parse(text) as unknown);

      const retryable = response.status === 429 || response.status >= 500;
      if (!retryable || attempt >= maxRetries) {
        throw new ApiError(response.status, `${method} ${path} → HTTP ${response.status}: ${text.slice(0, 200)}`);
      }
      await sleep(retryAfterMs(response.headers.get("retry-after")) ?? backoffMs(attempt));
    }
  }

  return { request, requestCount: () => requests };
}

function backoffMs(attempt: number): number {
  return Math.min(1000 * 2 ** attempt, 60_000);
}

function retryAfterMs(header: string | null): number | null {
  if (!header) return null;
  const seconds = Number(header);
  if (Number.isFinite(seconds)) return Math.max(0, seconds * 1000);
  const at = Date.parse(header);
  return Number.isNaN(at) ? null : Math.max(0, at - Date.now());
}
