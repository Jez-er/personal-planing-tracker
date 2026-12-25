import type { SyncRun } from "../db/schema.ts";

/** Markdown-звіт розвідки. Лише агрегати, без назв задач, списків і тегів. */
export function diagnosticsReport(run: SyncRun): string {
  const d = run.stats!.diagnostics!;
  const table = (head: string[], rows: Array<Array<string | number>>) =>
    [head, head.map(() => "---"), ...rows].map((r) => `| ${r.join(" | ")} |`).join("\n");
  return [
    "# Звіт розвідки TickTick Open API", "",
    `Повна звірка ${run.finishedAt!.toISOString()}, запитів: ${run.stats!.requests}. Часовий пояс акаунта: ${d.timeZone ?? "невідомо"}.`, "",
    table(["Дані", "Кількість"], d.entities), "",
    "## Найстаріші дати", "",
    table(["Поле", "Дата"], Object.entries(d.oldest).map(([k, v]) => [k, v?.slice(0, 10) ?? "немає"])), "",
    "## Час створення", "",
    `- createdTime є у ${d.created.withCreated} задач, modifiedTime — у ${d.created.withModified}.`,
    `- Час із id збігся з createdTime (±1 хв): звичайні ${d.created.plain.join(" із ")}, повторювані ${d.created.recurring.join(" із ")}.`, "",
    "## Архівовані списки та Inbox", "",
    `- Видно лише з явними projectIds: архівовані ${d.onlyWithProjectIds.closed}, Inbox ${d.onlyWithProjectIds.inbox}.`,
    `- Той самий id у різних станах: ${d.conflictingIds}.`, "",
    "## Поля задачі", "",
    table(["Поле", "Тип", "Заповнено", "У документації"], d.fields.map((f) => [f.name, f.types.join(", "), f.filled, f.documented ? "так" : "ні"])), "",
    "## Попередження", "", ...(run.warnings.length ? run.warnings.map((w) => `- ${w}`) : ["Немає."]), "",
  ].join("\n");
}
