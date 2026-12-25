import Link from "next/link";
import type { ReactNode } from "react";
import { formatDelta } from "../../src/format.ts";
import type { Sphere } from "../../src/metrics/model.ts";

export const sphereColor = (sphere: Pick<Sphere, "slot"> | undefined) => `var(--s${sphere?.slot ?? 0})`;

export function Swatch({ color }: { color: string }) {
  return <span aria-hidden className="inline-block size-2.5 shrink-0 rounded-sm" style={{ background: color }} />;
}

export function PageTitle({ title, note, children }: { title: string; note?: ReactNode; children?: ReactNode }) {
  return (
    <header className="flex flex-wrap items-end justify-between gap-x-6 gap-y-3">
      <div>
        <h1 className="text-2xl font-semibold">{title}</h1>
        {note && <p className="text-muted mt-1">{note}</p>}
      </div>
      {children}
    </header>
  );
}

export function Section({ title, note, hint, aside, children }: { title: string; note?: ReactNode; hint?: string; aside?: ReactNode; children: ReactNode }) {
  return (
    <section className="mt-10">
      <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
        <h2 className="text-lg font-semibold">{title}{hint && <Hint text={hint} />}</h2>
        {aside}
      </div>
      {note && <p className="text-muted mt-1 max-w-prose text-sm">{note}</p>}
      <div className="mt-3">{children}</div>
    </section>
  );
}

/** Формула метрики. Працює без JS і з клавіатури; відкрита лише одна підказка. */
export function Hint({ text }: { text: string }) {
  return (
    <details name="hint" className="relative ml-1.5 inline-block align-middle text-sm font-normal">
      <summary aria-label="Як це пораховано" className="border-line text-muted flex size-5 cursor-pointer list-none items-center justify-center rounded-full border text-xs [&::-webkit-details-marker]:hidden">?</summary>
      <span className="border-line bg-card text-ink absolute top-7 left-1/2 z-20 block w-64 -translate-x-1/3 rounded-md border p-3 leading-snug shadow-lg">{text}</span>
    </details>
  );
}

export function Stats({ children }: { children: ReactNode }) {
  return <dl className="border-line mt-6 grid grid-cols-2 gap-x-6 gap-y-5 border-y py-5 sm:grid-cols-3 lg:grid-cols-5">{children}</dl>;
}

export function Stat({ label, value, href, hint, note }: { label: string; value: ReactNode; href?: string; hint?: string; note?: ReactNode }) {
  return (
    <div>
      <dt className="text-muted text-sm">{label}{hint && <Hint text={hint} />}</dt>
      <dd className="mt-1">
        <span className="text-xl font-semibold">{href ? <Num href={href}>{value}</Num> : value}</span>
        {note && <span className="text-muted block text-sm">{note}</span>}
      </dd>
    </div>
  );
}

/** Число, що відкриває список задач, з яких воно складається. */
export function Num({ href, children }: { href: string; children: ReactNode }) {
  return <Link href={href} className="decoration-line hover:decoration-accent underline underline-offset-4">{children}</Link>;
}

export function TextLink({ href, children }: { href: string; children: ReactNode }) {
  return <Link href={href} className="text-accent text-sm underline underline-offset-2">{children}</Link>;
}

export function Table({ head, children }: { head: ReactNode[]; children: ReactNode }) {
  return (
    <div className="border-line bg-card overflow-x-auto rounded-md border">
      <table className="w-full text-left tabular-nums">
        <thead>
          <tr className="text-muted text-sm">{head.map((h, i) => <th key={i} className={`px-3 py-2 font-medium sm:px-4 ${i ? "text-right" : ""}`}>{h}</th>)}</tr>
        </thead>
        <tbody>{children}</tbody>
      </table>
    </div>
  );
}

export function Row({ cells, strong }: { cells: ReactNode[]; strong?: boolean }) {
  return (
    <tr className={`border-line border-t ${strong ? "font-semibold" : ""}`}>
      {cells.map((c, i) => <td key={i} className={`px-3 py-2 align-top sm:px-4 ${i ? "text-right" : ""}`}>{c}</td>)}
    </tr>
  );
}

/** Табличний двійник графіка. */
export function ChartTable({ head, rows }: { head: string[]; rows: ReactNode[][] }) {
  return (
    <details className="mt-2">
      <summary className="text-muted cursor-pointer text-sm">Показати таблицею</summary>
      <div className="mt-2"><Table head={head}>{rows.map((cells, i) => <Row key={i} cells={cells} />)}</Table></div>
    </details>
  );
}

export const Empty = ({ children }: { children: ReactNode }) => <p className="text-muted">{children}</p>;

/** Зміна факту. Не зелена й не червона: більше годин не означає «краще». */
export const Delta = ({ minutes, to }: { minutes: number; to?: string }) => <span className="text-muted">{formatDelta(minutes)}{to ? ` ${to}` : ""}</span>;

export interface BarRow {
  key: string;
  label: ReactNode;
  color: string;
  plan: number;
  fact: number;
  planText: string;
  factText: string;
  planHref: string;
  factHref: string;
  note?: ReactNode;
}

/** Факт поверх плану на спільній шкалі від нуля. */
export function PlanFactBars({ rows }: { rows: BarRow[] }) {
  const max = Math.max(1, ...rows.flatMap((r) => [r.plan, r.fact]));
  const width = (v: number) => `${(v / max) * 100}%`;
  return (
    <div>
      <p className="text-muted mb-3 text-sm">Товста смуга — факт, тонка сіра — план.</p>
      <ul className="space-y-4">
        {rows.map((r) => (
          <li key={r.key} className="grid grid-cols-[1fr_auto] items-center gap-x-4 gap-y-1 sm:grid-cols-[11rem_1fr_11rem]">
            <span className="flex items-center gap-2 font-medium"><Swatch color={r.color} />{r.label}</span>
            <span className="order-last col-span-2 space-y-0.5 sm:order-none sm:col-span-1" aria-hidden>
              <span className="block h-3 rounded-r-sm" style={{ width: width(r.fact), background: r.color }} title={`Факт ${r.factText}`} />
              <span className="bg-track block h-1.5 rounded-r-sm" style={{ width: width(r.plan) }} title={`План ${r.planText}`} />
            </span>
            <span className="text-right text-sm tabular-nums">
              <Num href={r.factHref}><b className="font-semibold">{r.factText}</b></Num>
              <span className="text-muted block">план <Num href={r.planHref}>{r.planText}</Num></span>
              {r.note && <span className="block">{r.note}</span>}
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}

export function Meter({ value, planned = 0, max, label, over }: { value: number; planned?: number; max: number; label: string; over?: boolean }) {
  const width = (v: number) => `${Math.min(100, max > 0 ? (v / max) * 100 : 0)}%`;
  return (
    <div role="img" aria-label={label} className="flex h-2.5 gap-0.5 overflow-hidden rounded-sm" style={{ background: "var(--h0)" }}>
      <span style={{ width: width(value), background: over ? "var(--bad)" : "var(--accent)" }} />
      {planned > 0 && <span style={{ width: width(planned), background: "var(--track)" }} />}
    </div>
  );
}
