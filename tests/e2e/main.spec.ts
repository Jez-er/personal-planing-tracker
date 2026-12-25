import { expect, test, type Page } from "@playwright/test";

const minutes = (text: string) => {
  const [, h] = /(\d+)\s*год/.exec(text) ?? [];
  const [, m] = /(\d+)\s*хв/.exec(text) ?? [];
  return Number(h ?? 0) * 60 + Number(m ?? 0);
};
const stat = (page: Page, label: string) => page.locator("dl > div", { has: page.locator("dt", { hasText: label }) }).locator("dd");

test("усі розділи відкриваються без помилок і не виходять за екран", async ({ page }) => {
  const errors: string[] = [];
  page.on("console", (m) => m.type() === "error" && errors.push(m.text()));
  page.on("pageerror", (e) => errors.push(e.message));
  for (const width of [1280, 390]) {
    await page.setViewportSize({ width, height: 850 });
    for (const path of ["/", "/?p=month", "/?p=year", "/day", "/time?p=month", "/planning?p=month", "/backlog", "/goals", "/report", "/settings", "/settings/spheres", "/settings/unassigned", "/settings/sync", "/tasks?set=fact&p=month"]) {
      await page.goto(path);
      await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
      expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth), `${path} на ${width}px`).toBeLessThanOrEqual(0);
    }
  }
  expect(errors).toEqual([]);
  await expect(page.getByRole("link", { name: "Фокус і звички" })).toHaveCount(0);
});

test("число веде на список із такою самою сумою", async ({ page }) => {
  await page.goto("/?p=month");
  const value = stat(page, "Фактичний час").getByRole("link");
  const text = await value.innerText();
  await value.click();
  await expect(page.getByRole("heading", { name: "Фактичний час" })).toBeVisible();
  await expect(page.locator("header p")).toContainText(`разом ${text}`);
});

test("огляд дня з клавіатури змінює факт", async ({ page }) => {
  await page.goto("/day");
  const rows = page.getByRole("list", { name: "Блоки дня" }).getByRole("listitem");
  const first = rows.first();
  await first.focus();
  await page.keyboard.press("ArrowRight");
  await expect(first.getByTestId("state")).toContainText("Насправді");
  await page.keyboard.press("x");
  await expect(first.getByTestId("state")).toContainText("Не робив");
  await expect(rows.nth(1)).toBeFocused();
  await page.keyboard.press("a");
  await expect(page.getByRole("button", { name: "Усе переглянуто" })).toBeVisible();
  await expect(stat(page, "Факт").first()).toContainText(/підтверджено\s+100\s*%/);

  const before = minutes(await stat(page, "Факт").first().innerText());
  await page.getByText("Додати незаплановане заняття").click();
  await page.getByLabel("Що робив").fill("Ремонт велосипеда");
  await page.getByLabel("Хвилин", { exact: true }).fill("40");
  await page.getByRole("button", { name: "Додати", exact: true }).click();
  await expect(page.getByRole("list", { name: "Поза планом" })).toContainText("Ремонт велосипеда");
  await expect.poll(async () => minutes(await stat(page, "Факт").first().innerText())).toBe(before + 40);
  await page.reload();
  await expect(first.getByTestId("state")).toContainText("Не робив");
});

test("нове правило показує вплив і діє на всю історію", async ({ page }) => {
  await page.goto("/settings/spheres");
  await page.getByLabel("Значення").fill("кіно");
  await expect(page.getByText(/Відповідає: \d+ задач/)).toBeVisible();
  await page.locator("form", { hasText: "Додати правило" }).getByLabel("Сфера").selectOption({ label: "Спорт" });
  await page.getByRole("button", { name: "Додати правило" }).click();
  await expect(page.getByRole("button", { name: "Видалити правило «кіно»" })).toBeVisible();
  await page.goto("/time?p=month");
  await expect(page.getByRole("table").first()).toContainText("Спорт");
});

test("редагування цілі не змінює її історію", async ({ page }) => {
  await page.goto("/goals");
  await page.getByText(/^Історія \(/).click();
  const history = page.locator("article table");
  const before = await history.innerText();
  await page.getByText("Змінити", { exact: true }).click();
  await page.locator("article").getByLabel("Число").fill("20");
  await page.getByRole("button", { name: "Зберегти" }).click();
  await expect(page.getByText("Минулі періоди не змінилися")).toBeVisible();
  await expect(page.locator("article").first()).toContainText("з 20 год");
  expect(await history.innerText()).toBe(before);
});

test("звіт, експорт і копія завантажуються", async ({ request }) => {
  const report = await request.get("/api/report");
  expect(await report.text()).toContain("## Час за сферами");
  expect(await (await request.get("/api/export?format=csv")).text()).toContain("Ліпити вазу");
  expect((await (await request.get("/api/export?format=json")).json()).tasks.length).toBeGreaterThan(100);
  expect((await (await request.get("/api/backup")).body()).subarray(0, 2)).toEqual(Buffer.from([0x1f, 0x8b]));
});
