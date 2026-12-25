import { defineConfig } from "@playwright/test";

const DATABASE_URL = process.env.E2E_DATABASE_URL;
if (!DATABASE_URL) throw new Error("Вкажи E2E_DATABASE_URL: адресу окремої бази, у назві якої є e2e");

export default defineConfig({
  testDir: "tests/e2e",
  testMatch: "*.spec.ts",
  // Сценарії змінюють спільну базу, тому йдуть по черзі.
  workers: 1,
  use: {
    baseURL: "http://127.0.0.1:3100",
    locale: "uk-UA",
    launchOptions: process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {},
  },
  webServer: {
    command: "node tests/e2e/seed.ts && npx next start -H 127.0.0.1 -p 3100",
    url: "http://127.0.0.1:3100",
    env: { DATABASE_URL, NEXT_TELEMETRY_DISABLED: "1" },
    timeout: 60_000,
  },
});
