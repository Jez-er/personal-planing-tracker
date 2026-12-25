import type { ReactNode } from "react";
import type { SyncRun } from "../src/db/schema.ts";
import { completedBlocks, loadStatus } from "../src/queries/status.ts";
import { addDays, kyivDay, weekStart } from "../src/time/kyiv.ts";
import { requestSync } from "./actions.ts";
import { AutoRefresh } from "./auto-refresh.tsx";
import { getDb } from "./db.ts";
import { formatDateTime, formatDay, formatDuration, formatNumber } from "./format.ts";

export const dynamic = "force-dynamic";

const STATUS = { queued: "у черзі", running: "триває", success: "успішно", failed: "помилка" } as const;
const KIND = { full: "Повна звірка", partial: "Оновлення" } as const;

export default async function StatusPage({ searchParams }: { searchParams: Promise<{ week?: string | string[] }> }) {
  const { week } = await searchParams;
  const now = new Date();
  const monday = typeof week === "string" && /^\d{4}-\d\d-\d\d$/.test(week) && !Number.isNaN(Date.parse(week))
    ? weekStart(week)
    : addDays(weekStart(kyivDay(now)), -7);
  const db = getDb();
  const status = await loadStatus(db, now);
  const blocks = await completedBlocks(db, monday);
  const busy = status.runs.some((r) => r.status === "running" || r.status === "queued");
  const diagnostics = status.lastFull?.stats?.diagnostics;

  return (
    <>
      <AutoRefresh everyMs={busy || !status.lastSuccess ? 3_000 : 30_000} />
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold">Стан синхронізації</h1>
          <p className="text-muted mt-1">
            {status.lastSuccess ? `Останнє успішне оновлення: ${formatDateTime(status.lastSuccess.finishedAt!)}` : "Даних ще немає"}
          </p>
        </div>
        <form action={requestSync} className="flex gap-2">
          <button name="kind" value="partial" disabled={busy} className="bg-accent text-on-accent rounded-md px-4 py-2 font-medium disabled:opacity-50">
            {busy ? "Оновлюється…" : "Оновити"}
          </button>
          <button name="kind" value="full" disabled={busy} className="border-line bg-card rounded-md border px-4 py-2 disabled:opacity-50">Повна звірка</button>
        </form>
      </header>

      <Notice status={status} busy={busy} />

      <dl className="border-line mt-8 grid grid-cols-2 gap-6 border-y py-6 sm:grid-cols-4">
        <Fact label="Задач у базі" value={formatNumber(status.tasks.total)} />
        <Fact label="Найстаріший блок" value={status.tasks.oldest ? formatDay(kyivDay(status.tasks.oldest)) : "немає"} />
        <Fact label="Змін у журналі" value={formatNumber(status.changes)} />
        <Fact label="Зникло з TickTick" value={formatNumber(status.tasks.missing)} />
      </dl>

      <Section
        title={`Завершені блоки: ${formatDay(monday)} – ${formatDay(addDays(monday, 6))}`}
        note="Сума планової тривалості завершених блоків із годинами. Накладання не враховано, тож це число для звірки з TickTick, а не фактичний час."
        aside={
          <nav className="flex gap-4 text-sm" aria-label="Тиждень">
            <a className="text-accent underline" href={`/?week=${addDays(monday, -7)}`}>Попередній</a>
            <a className="text-accent underline" href={`/?week=${addDays(monday, 7)}`}>Наступний</a>
          </nav>
        }
      >
        {blocks.length === 0 ? <p className="text-muted">За цей тиждень завершених блоків немає.</p> : (
          <Table head={["Список", "Блоків", "Хвилин", "Час"]}>
            {blocks.map((b) => (
              <Row key={b.projectId} cells={[b.list ?? (b.projectId.startsWith("inbox") ? "Inbox" : "Невідомий список"), formatNumber(b.blocks), formatNumber(b.minutes), formatDuration(b.minutes)]} />
            ))}
            <Row strong cells={["Разом", formatNumber(sum(blocks.map((b) => b.blocks))), formatNumber(sum(blocks.map((b) => b.minutes))), formatDuration(sum(blocks.map((b) => b.minutes)))]} />
          </Table>
        )}
      </Section>

      <Section title="Останні запуски">
        {status.runs.length === 0 ? <p className="text-muted">Запусків ще не було.</p> : (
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
        {status.snapshots.length === 0 ? <p className="text-muted">Знімків ще немає.</p> : (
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

function Notice({ status, busy }: { status: Awaited<ReturnType<typeof loadStatus>>; busy: boolean }) {
  const last = status.runs.find((r) => r.status === "success" || r.status === "failed");
  const running = status.runs.some((r) => r.status === "running");
  let message: string | null = null;
  if (status.hasToken === false) message = "Немає токена TickTick. Додай TICKTICK_API_TOKEN у файл .env і виконай docker compose up -d.";
  else if (!status.workerAlive && !running) message = "Фонова синхронізація не працює. Перевір: docker compose logs worker.";
  else if (last?.status === "failed") message = `Остання синхронізація не вдалася: ${last.error ?? "невідома помилка"}${status.lastSuccess ? " Нижче попередні дані." : ""}`;
  if (message) return <p role="alert" className="border-bad text-bad bg-card mt-6 rounded-md border px-4 py-3">{message}</p>;
  if (busy && !status.lastFull) {
    return <p role="status" className="border-line bg-card mt-6 rounded-md border px-4 py-3">Перше завантаження історії триває кілька хвилин. Сторінка оновиться сама.</p>;
  }
  return null;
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

function Fact({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <dt className="text-muted text-sm">{label}</dt>
      <dd className="mt-1 text-xl font-semibold tabular-nums">{value}</dd>
    </div>
  );
}

function Section({ title, note, aside, children }: { title: string; note?: string; aside?: ReactNode; children: ReactNode }) {
  return (
    <section className="mt-10">
      <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
        <h2 className="text-lg font-semibold">{title}</h2>
        {aside}
      </div>
      {note && <p className="text-muted mt-1 max-w-prose text-sm">{note}</p>}
      <div className="mt-3">{children}</div>
    </section>
  );
}

function Table({ head, children }: { head: string[]; children: ReactNode }) {
  return (
    <div className="border-line bg-card overflow-x-auto rounded-md border">
      <table className="w-full text-left tabular-nums">
        <thead>
          <tr className="text-muted text-sm">
            {head.map((h, i) => <th key={h} className={`px-4 py-2 font-medium ${i ? "text-right" : ""}`}>{h}</th>)}
          </tr>
        </thead>
        <tbody>{children}</tbody>
      </table>
    </div>
  );
}

function Row({ cells, strong }: { cells: ReactNode[]; strong?: boolean }) {
  return (
    <tr className={`border-line border-t ${strong ? "font-semibold" : ""}`}>
      {cells.map((c, i) => <td key={i} className={`px-4 py-2 align-top ${i ? "text-right" : ""}`}>{c}</td>)}
    </tr>
  );
}

const sum = (values: number[]) => values.reduce((a, b) => a + b, 0);
