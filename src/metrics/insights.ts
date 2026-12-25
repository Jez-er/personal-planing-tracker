import { formatDelta, formatPercent, plural, pluralDays } from "../format.ts";
import type { Entry } from "./facts.ts";
import { groupTime } from "./facts.ts";
import { MIN_RECORDS, type Dataset, type Range } from "./model.ts";
import { completion, moves, type dayLoads } from "./planning.ts";
import type { SetName } from "./sets.ts";

export interface Insight {
  text: string;
  set: SetName;
  filter: Record<string, string>;
  /** Що більше, то вище в списку. */
  weight: number;
}

interface Input {
  ds: Dataset;
  range: Range;
  now: number;
  previous: Range;
  previousNow: number;
  facts: Entry[];
  previousFacts: Entry[];
  loads: ReturnType<typeof dayLoads>;
  comparedTo: string;
}

/** Прості правила без ШІ: лише факти, без оцінок і причин. Менше 5 записів — мовчимо. */
export function insights(i: Input, limit = 3): Insight[] {
  const out: Insight[] = [];
  for (const row of groupTime(i.ds, "sphere", [], i.facts, i.previousFacts)) {
    const change = row.fact - row.previousFact;
    const records = [...i.facts, ...i.previousFacts].filter((e) => String(e.sphereId ?? "none") === row.key).length;
    if (records >= MIN_RECORDS && Math.abs(change) >= 60) {
      out.push({ text: `${row.name}: ${formatDelta(change)} ${i.comparedTo}`, set: "fact", filter: { sphere: row.key }, weight: Math.abs(change) / 60 });
    }
  }

  // Основа висновку — увесь журнал перенесень за період, а не одна задача.
  const moved = moves(i.ds, i.range);
  const top = moved.byTask[0];
  if (moved.total >= MIN_RECORDS && top && top.count >= 3) {
    out.push({ text: `Задачу «${top.task.title}» перенесено ${plural(top.count, "раз", "рази", "разів")}`, set: "moved", filter: { task: top.task.id }, weight: top.count });
  }

  const overloaded = i.loads.filter((d) => d.overloaded).length;
  const records = i.loads.filter((d) => d.minutes > 0).length;
  if (overloaded && records >= MIN_RECORDS) {
    out.push({ text: `Понад ${i.ds.settings.overloadHours} год у блоках: ${pluralDays(overloaded)} із ${records}`, set: "overload", filter: {}, weight: overloaded * 2 });
  }

  const [current, before] = [completion(i.ds, i.range, i.now).byCount, completion(i.ds, i.previous, i.previousNow).byCount];
  if (current.value !== null && before.value !== null && Math.abs(current.value - before.value) >= 0.1) {
    out.push({
      text: `Виконання плану: ${formatPercent(current.value)}, раніше ${formatPercent(before.value)}`,
      set: "settled", filter: {}, weight: Math.abs(current.value - before.value) * 20,
    });
  }
  return out.sort((a, b) => b.weight - a.weight).slice(0, limit);
}
