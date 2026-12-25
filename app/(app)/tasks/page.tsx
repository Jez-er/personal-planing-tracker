import Link from "next/link";
import { formatDay, formatDuration, pluralTasks } from "../../../src/format.ts";
import { rowsFor, SETS, type Filter, type SetName } from "../../../src/metrics/sets.ts";
import { sum } from "../../../src/metrics/model.ts";
import { parsePeriod } from "../../../src/time/period.ts";
import { assignSphere } from "../../actions.ts";
import { getDataset, getNow, getToday, type SearchParams } from "../../context.ts";
import { Empty, PageTitle, Row, sphereColor, Swatch, Table } from "../../ui/kit.tsx";
import { SphereSelect } from "../../ui/sphere-select.tsx";

const LIMIT = 500;
/** Ці набори показують стан зараз і від періоду не залежать. */
const TIMELESS = new Set<SetName>(["open", "noDate", "late", "progress", "unassigned"]);

export default async function TasksPage({ searchParams }: { searchParams: SearchParams }) {
  const search = await searchParams;
  const ds = await getDataset();
  const one = (key: string) => (typeof search[key] === "string" ? (search[key] as string) : undefined);
  const name = one("set");
  const set: SetName = name && Object.hasOwn(SETS, name) ? (name as SetName) : "plan";
  const period = parsePeriod(search, getToday());
  const filter: Filter = {
    sphere: one("sphere"), list: one("list"), tag: one("tag"), task: one("task"), weekday: one("weekday"), hour: one("hour"), outcome: one("outcome"),
  };
  const rows = rowsFor(ds, set, period.range, filter, getNow()).sort((a, b) => (a.day ?? "9") < (b.day ?? "9") ? -1 : (a.day ?? "9") > (b.day ?? "9") ? 1 : (b.minutes ?? 0) - (a.minutes ?? 0));
  const minutes = sum(rows.map((r) => r.minutes ?? 0));
  const spheres = [...ds.spheres.values()].map(({ id, name: label }) => ({ id, name: label }));
  const scope = [
    filter.sphere && (filter.sphere === "none" ? "Без сфери" : ds.spheres.get(Number(filter.sphere))?.name),
    filter.list && (ds.tasks.find((t) => t.projectId === filter.list)?.projectName ?? "Поза TickTick"),
    filter.tag && (filter.tag === "none" ? "Без тегу" : `#${filter.tag}`),
    filter.weekday && filter.hour && `${["понеділок", "вівторок", "середа", "четвер", "п'ятниця", "субота", "неділя"][Number(filter.weekday)]}, ${filter.hour}:00–${Number(filter.hour) + 1}:00`,
  ].filter(Boolean).join(", ");

  return (
    <>
      <PageTitle title={`${SETS[set]}${scope ? `: ${scope}` : ""}`} note={`${TIMELESS.has(set) ? "" : `${period.label}. `}${pluralTasks(rows.length)}${minutes ? `, разом ${formatDuration(minutes)}` : ""}`} />
      <div className="mt-6">
        {rows.length === 0 ? <Empty>Тут немає жодної задачі.</Empty> : (
          <Table head={["Задача", "День", "Список", "Сфера", "Час"]}>
            {rows.slice(0, LIMIT).map((r, i) => (
              <Row key={`${r.taskId}-${r.day}-${i}`} cells={[
                <span key="t">{r.title || "Без назви"}{r.note && <span className="text-muted block text-sm">{r.note}</span>}</span>,
                r.day ? <Link key="d" className="underline underline-offset-4" href={`/day?d=${r.day}`}>{formatDay(r.day)}</Link> : "без дати",
                (r.taskId && ds.byId.get(r.taskId)?.projectName) || "–",
                r.taskId ? <SphereSelect key="s" action={assignSphere} taskId={r.taskId} value={r.sphereId} spheres={spheres} color={sphereColor(ds.spheres.get(r.sphereId ?? 0))} />
                  : <span key="s" className="inline-flex items-center gap-2"><Swatch color={sphereColor(ds.spheres.get(r.sphereId ?? 0))} />{ds.spheres.get(r.sphereId ?? 0)?.name ?? "Без сфери"}</span>,
                r.minutes ? formatDuration(r.minutes) : "–",
              ]} />
            ))}
          </Table>
        )}
        {rows.length > LIMIT && <p className="text-muted mt-3">Показано перші {LIMIT}. Щоб побачити решту, вибери коротший період або сферу.</p>}
      </div>
    </>
  );
}
