import { formatDuration, formatTime } from "../../src/format.ts";
import { partMinutes, type Part } from "../../src/metrics/blocks.ts";
import type { Dataset } from "../../src/metrics/model.ts";
import { dayBounds, localTime } from "../../src/time/kyiv.ts";
import { sphereColor } from "./kit.tsx";

const HOUR = 3_600_000;
const PX_PER_HOUR = 44;

/** Вертикальна шкала дня. Блоки, що накладаються, стоять поруч. */
export function Timeline({ ds, day, parts, free, now }: { ds: Dataset; day: string; parts: Part[]; free: Array<{ start: number; end: number }>; now: number }) {
  const bounds = dayBounds(day);
  const floor = (t: number) => Math.floor(t / HOUR) * HOUR;
  const from = floor(Math.min(localTime(day, ds.settings.activeStart).getTime(), ...parts.map((p) => p.start)));
  const to = Math.min(bounds.end.getTime(), floor(Math.max(localTime(day, ds.settings.activeEnd).getTime(), ...parts.map((p) => p.end)) + HOUR - 1));
  const y = (t: number) => ((t - from) / HOUR) * PX_PER_HOUR;
  const hours = Array.from({ length: Math.round((to - from) / HOUR) + 1 }, (_, i) => from + i * HOUR);
  const placed = placeInLanes(parts);

  return (
    <div className="relative" style={{ height: y(to) + 12 }}>
      {hours.map((h) => (
        <div key={h} className="border-line absolute right-0 left-12 border-t" style={{ top: y(h) }}>
          <span className="text-muted absolute -top-2.5 -left-12 text-xs tabular-nums">{formatTime(h)}</span>
        </div>
      ))}
      <div className="absolute inset-y-0 right-0 left-14">
        {free.map((w) => (
          <div key={w.start} className="text-muted absolute inset-x-0 flex items-center justify-center text-xs" style={{ top: y(w.start), height: y(w.end) - y(w.start) }}>вільно {formatDuration(partMinutes(w))}</div>
        ))}
        {placed.map(({ part: p, lane, lanes }) => {
          const height = Math.max(14, y(p.end) - y(p.start) - 2);
          return (
            <div key={p.task.id} title={`${p.task.title}, ${formatTime(p.start)}–${formatTime(p.end)}`}
              className={`bg-card absolute overflow-hidden rounded-sm border-l-4 px-2 text-sm leading-tight shadow-sm ${p.task.status === -1 ? "line-through opacity-60" : ""}`}
              style={{ top: y(p.start), height, left: `${(lane / lanes) * 100}%`, width: `calc(${100 / lanes}% - 4px)`, borderColor: sphereColor(ds.spheres.get(p.task.sphereId ?? 0)) }}>
              <span className={`block truncate ${height < 24 ? "text-xs leading-none" : "pt-1"}`}>{p.task.status === 2 && <span aria-label="завершено">✓ </span>}{p.task.title}</span>
              {height >= 40 && <span className="text-muted text-xs">{formatTime(p.start)}–{formatTime(p.end)}</span>}
            </div>
          );
        })}
        {now >= from && now < to && <div className="border-bad absolute inset-x-0 border-t-2" style={{ top: y(now) }} aria-label="Зараз" />}
      </div>
    </div>
  );
}

/** Розкладає блоки по стовпцях у межах кожної групи, що накладається. */
function placeInLanes(parts: Part[]) {
  const sorted = [...parts].sort((a, b) => a.start - b.start || b.end - a.end);
  const out: Array<{ part: Part; lane: number; lanes: number }> = [];
  let group: typeof out = [];
  let ends: number[] = [];
  const close = () => { for (const item of group) item.lanes = ends.length; out.push(...group); group = []; ends = []; };
  for (const part of sorted) {
    if (ends.every((e) => e <= part.start)) close();
    let lane = ends.findIndex((e) => e <= part.start);
    if (lane === -1) lane = ends.push(0) - 1;
    ends[lane] = part.end;
    group.push({ part, lane, lanes: 1 });
  }
  close();
  return out;
}
