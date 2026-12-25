import Link from "next/link";
import type { Period, PeriodKind } from "../../src/time/period.ts";
import { addDays } from "../../src/time/kyiv.ts";
import { secondary } from "./buttons.ts";

const NAMES: Record<Exclude<PeriodKind, "custom">, string> = { day: "День", week: "Тиждень", month: "Місяць", year: "Рік" };

/** Один фільтр періоду над усім, що від нього залежить. */
export function PeriodPicker({ period, path, extra = "" }: { period: Period; path: string; extra?: string }) {
  const { range, kind } = period;
  const href = (query: string) => `${path}?${query}${extra}`;
  return (
    <nav aria-label="Період" className="mt-4 flex flex-wrap items-center gap-2">
      <Link href={href(period.previousQuery)} className={secondary} aria-label="Попередній період">←</Link>
      <span className="min-w-52 text-center font-medium">{period.label}</span>
      <Link href={href(period.nextQuery)} className={secondary} aria-label="Наступний період">→</Link>
      <span className="border-line bg-card ml-auto flex rounded-md border p-0.5">
        {(Object.keys(NAMES) as Array<keyof typeof NAMES>).map((k) => (
          <Link key={k} href={href(`p=${k}${kind === "year" ? "" : `&d=${range.from}`}`)} aria-current={k === kind ? "true" : undefined}
            className={`rounded px-3 py-1 ${k === kind ? "bg-accent text-on-accent font-medium" : "text-muted"}`}>{NAMES[k]}</Link>
        ))}
      </span>
      <details name="hint" className="relative">
        <summary className={`${secondary} cursor-pointer list-none [&::-webkit-details-marker]:hidden`}>Інший період</summary>
        <form action={path} className="border-line bg-card absolute right-0 z-20 mt-1 flex items-end gap-2 rounded-md border p-3 shadow-lg">
          <input type="hidden" name="p" value="custom" />
          <label className="text-muted text-sm">Від<input className="text-ink block" type="date" name="from" defaultValue={range.from} required /></label>
          <label className="text-muted text-sm">До<input className="text-ink block" type="date" name="to" defaultValue={addDays(range.to, -1)} required /></label>
          <button className={secondary}>Показати</button>
        </form>
      </details>
    </nav>
  );
}
