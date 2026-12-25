import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { createClient } from "../src/ticktick/client.ts";
import { runProbe } from "../src/ticktick/probe.ts";

if (existsSync(".env")) process.loadEnvFile(".env");
const token = process.env.TICKTICK_API_TOKEN?.trim();
if (!token) {
  console.error("Немає TICKTICK_API_TOKEN. Скопіюй .env.example у .env і встав токен.");
  process.exit(1);
}

const client = createClient({ token });
try {
  // Перевірка токена, щоб не робити сотні запитів із 401.
  await client.request("GET", "/open/v1/project");
} catch (error) {
  console.error("TickTick не прийняв перший запит:", error instanceof Error ? error.message : error);
  process.exit(1);
}

const { report, control, raw } = await runProbe(client, new Date(), (line) => console.log(`→ ${line}`));
mkdirSync("data/probe", { recursive: true });
writeFileSync("data/probe/raw.json", JSON.stringify(raw, null, 2), { mode: 0o600 });
writeFileSync("docs/api-findings.md", report);

console.log("\nКонтрольний тиждень 14–20.12.2026:");
console.table(control);
console.log("Звіт: docs/api-findings.md\nСирі дані: data/probe/raw.json (не в git)");
