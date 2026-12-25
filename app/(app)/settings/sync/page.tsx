import type { SyncRun } from "../../../../src/db/schema.ts";
import { formatDateTime, formatDay, formatDuration, formatNumber } from "../../../../src/format.ts";
import { completedBlocks, loadStatus } from "../../../../src/queries/status.ts";
import { addDays, kyivDay, weekStart } from "../../../../src/time/kyiv.ts";
import { isDay } from "../../../../src/time/period.ts";
import { requestSync } from "../../../actions.ts";
import { getDb } from "../../../db.ts";
import { primary, secondary } from "../../../ui/buttons.ts";
import { Empty, PageTitle, Row, Section, Stat, Stats, Table, TextLink } from "../../../ui/kit.tsx";

const STATUS = { queued: "у черзі", running: "триває", success: "успішно", failed: "помилка" } as const;
const KIND = { full: "Повна звірка", partial: "Оновлення" } as const;

export default async function StatusPage({ searchParams }: { searchParams: Promise<{ week?: string | string[] }> }) {
  const { week } = await searchParams;
  const now = new Date();
  const monday = isDay(week)
    ? weekStart(week)
    : addDays(weekStart(kyivDay(now)), -7);
  const db = getDb();
  const status = await loadStatus(db);
  const blocks = await completedBlocks(db, monday);
  const busy = status.runs.some((r) => r.status === "running" || r.status === "queued");
  const diagnostics = status.lastFull?.stats?.diagnostics;

  return (
    <>
      <PageTitle title="Стан синхронізації" note={status.lastSuccess ? `Останнє успішне оновлення: ${formatDateTime(status.lastSuccess.finishedAt!)}` : "Даних ще немає"}>
        <form action={requestSync} className="flex gap-2">
          <button name="kind" value="partial" disabled={busy} className={primary}>{busy ? "Оновлюється…" : "Оновити зараз"}</button>
          <button name="kind" value="full" disabled={busy} className={secondary}>Повна звірка</button>
        </form>
      </PageTitle>
      {busy && !status.lastFull && <p role="status" className="border-line bg-card mt-6 rounded-md border px-4 py-3">Перше завантаження історії триває кілька хвилин. Сторінка оновиться сама.</p>}

      <Stats>
        <Stat label="Задач у базі" value={formatNumber(status.tasks.total)} />
        <Stat label="Найстаріший блок" value={status.tasks.oldest ? formatDay(kyivDay(status.tasks.oldest)) : "немає"} />
        <Stat label="Змін у журналі" value={formatNumber(status.changes)} />
        <Stat label="Зникло з TickTick" value={formatNumber(status.tasks.missing)} hint="Задачі, яких не побачила остання повна звірка. Їх не видалено, але в метрики вони не входять." />
      </Stats>

      <Section
        title={`Завершені блоки: ${formatDay(monday)} – ${formatDay(addDays(monday, 6))}`}
        note="Сума планової тривалості завершених блоків із годинами. Накладання не враховано, тож це число для звірки з TickTick, а не фактичний час."
        aside={
          <nav className="flex gap-4 text-sm" aria-label="Тиждень">
            <TextLink href={`/settings/sync?week=${addDays(monday, -7)}`}>Попередній</TextLink>
            <TextLink href={`/settings/sync?week=${addDays(monday, 7)}`}>Наступний</TextLink>
          </nav>
        }
      >
        {blocks.length === 0 ? <Empty>За цей тиждень завершених блоків немає.</Empty> : (
          <Table head={["Список", "Блоків", "Хвилин", "Час"]}>
            {blocks.map((b) => (
              <Row key={b.projectId} cells={[b.list ?? (b.projectId.startsWith("inbox") ? "Inbox" : "Невідомий список"), formatNumber(b.blocks), formatNumber(b.minutes), formatDuration(b.minutes)]} />
            ))}
            <Row strong cells={["Разом", formatNumber(sum(blocks.map((b) => b.blocks))), formatNumber(sum(blocks.map((b) => b.minutes))), formatDuration(sum(blocks.map((b) => b.minutes)))]} />
          </Table>
        )}
      </Section>

      <Section title="Останні запуски">
        {status.runs.length === 0 ? <Empty>Запусків ще не було.</Empty> : (
          <Table head={["Запуск", "Стан", "Задач", "Нових", "Змін"]}>
            {status.runs.map((r) => (
              <Row key={r.id} cells={[
                `${KIND[r.kind]}, ${formatDateTime(r.startedAt ?? r.requestedAt)}`,
                <RunStatus key="s" run={r} />,
                ...[r.stats?.tasks, r.stats?.newTasks, r.stats?.changes].map((n) => (n === undefined ? "–" : formatNumber(n))),
              ]} />
            ))}
          </Table>
        )}
      </Section>

      <Section title="Ранкові плани" note="Знімок плану дня о 04:00. Запізнілий зроблено пізніше, бо застосунок не працював.">
        {status.snapshots.length === 0 ? <Empty>Знімків ще немає.</Empty> : (
          <Table head={["День", "Задач у плані", "Знято"]}>
            {status.snapshots.map((s) => (
              <Row key={s.day} cells={[formatDay(s.day), formatNumber(s.items), `${formatDateTime(s.takenAt)}${s.late ? ", із запізненням" : ""}`]} />
            ))}
          </Table>
        )}
      </Section>

      {diagnostics && (
        <Section
          title="Перевірка API"
          note="Результат останньої повної звірки. Звіт містить лише кількості, без назв задач і списків."
          aside={<a className="text-accent text-sm underline" href="/api/diagnostics">Відкрити звіт</a>}
        >
          <Table head={["Дані", "Кількість"]}>
            {diagnostics.entities.map(([name, n]) => <Row key={name} cells={[name, formatNumber(n)]} />)}
          </Table>
        </Section>
      )}
    </>
  );
}

function RunStatus({ run }: { run: SyncRun }) {
  return (
    <>
      <span className={run.status === "failed" ? "text-bad" : ""}>{STATUS[run.status]}</span>
      {run.error && <span className="text-muted block text-sm">{run.error}</span>}
      {run.warnings.map((w) => <span key={w} className="text-warn block text-sm">{w}</span>)}
    </>
  );
}

const sum = (values: number[]) => values.reduce((a, b) => a + b, 0);
