import { formatDayShort, formatMonth, plural } from "../../../src/format.ts";
import { goalHistory, goalStreak, versionFor, type Goal, type GoalResult, type GoalVersion } from "../../../src/metrics/goals.ts";
import type { Dataset } from "../../../src/metrics/model.ts";
import { loadGoals } from "../../../src/queries/dataset.ts";
import { archiveGoal, createGoal, updateGoal } from "../../actions.ts";
import { getDataset, getNow, getToday, rowsHref } from "../../context.ts";
import { getDb } from "../../db.ts";
import { ActionForm } from "../../ui/action-form.tsx";
import { primary, quiet, secondary } from "../../ui/buttons.ts";
import { GoalProgress } from "../../ui/goal-card.tsx";
import { Empty, Num, PageTitle, Row, Section, Table } from "../../ui/kit.tsx";
import { goalAmount, metText } from "../../ui/sections.tsx";

const TYPES = [["min_hours", "Не менше годин"], ["max_hours", "Не більше годин"], ["completed_count", "Завершених задач, не менше"], ["completion_rate", "Виконання плану, не нижче %"]] as const;

export default async function GoalsPage() {
  const ds = await getDataset();
  const goals = await loadGoals(getDb());
  const active = goals.filter((g) => !g.archivedOn);
  const archived = goals.filter((g) => g.archivedOn);
  return (
    <>
      <PageTitle title="Цілі" />
      <div className="mt-6 space-y-8">
        {active.length === 0 && <Empty>Цілей ще немає. Приклад: «Самоосвіта, не менше 6 годин на тиждень».</Empty>}
        {active.map((g) => <GoalBlock key={g.id} ds={ds} goal={g} />)}
      </div>

      <Section title="Нова ціль">
        <ActionForm action={createGoal} className="flex flex-wrap items-end gap-3">
          <label className="text-muted text-sm">Назва<input name="name" required maxLength={100} className="text-ink block w-56" /></label>
          <Conditions ds={ds} />
          <label className="text-muted text-sm">Період<select name="period" className="text-ink block"><option value="week">Тиждень</option><option value="month">Місяць</option></select></label>
          <label className="text-muted text-sm">Рахувати від<input type="date" name="since" defaultValue={getToday()} required className="text-ink block" /></label>
          <button className={primary}>Додати ціль</button>
        </ActionForm>
      </Section>

      {archived.length > 0 && (
        <Section title="Архів">
          <ul className="space-y-2">{archived.map((g) => (
            <li key={g.id} className="flex items-center gap-3"><span>{g.name}</span>
              <span className="text-muted text-sm">виконано {goalHistory(ds, g, getNow()).filter((r) => r.finished && r.met).length} з {goalHistory(ds, g, getNow()).filter((r) => r.finished).length}</span>
              <ActionForm action={archiveGoal}><input type="hidden" name="id" value={g.id} /><input type="hidden" name="restore" value="1" /><button className={quiet}>Повернути</button></ActionForm></li>
          ))}</ul>
        </Section>
      )}
    </>
  );
}

function GoalBlock({ ds, goal }: { ds: Dataset; goal: Goal }) {
  const history = goalHistory(ds, goal, getNow());
  const current = history[0];
  const streak = goalStreak(history);
  const finished = history.filter((r) => r.finished);
  // Майбутня ціль ще не має періодів, але редагувати її можна.
  const version = versionFor(goal, getToday()) ?? goal.versions[0];
  return (
    <article className="border-line border-b pb-6">
      {current ? <GoalProgress goal={goal} result={current} /> : <p><b className="font-medium">{goal.name}</b>: ще не почалася</p>}
      <p className="text-muted mt-2 text-sm">{version && scopeName(ds, version)}. Серія виконаних: {plural(streak, "період", "періоди", "періодів")} поспіль.</p>
      <div className="mt-2 flex flex-wrap items-start gap-x-6 gap-y-2">
        {finished.length > 0 && (
          <details className="grow basis-80">
            <summary className="text-accent cursor-pointer text-sm">Історія ({finished.length})</summary>
            <div className="mt-2"><Table head={["Період", "Результат", "Ціль", "Стан"]}>
              {finished.map((r) => <Row key={r.range.from} cells={[periodName(goal, r), <Num key="d" href={historyHref(r)}>{goalAmount(r.version.type, r.done)}</Num>, goalAmount(r.version.type, r.version.target), metText(r)]} />)}
            </Table></div>
          </details>
        )}
        {version && (
          <details className="grow basis-80">
            <summary className="text-accent cursor-pointer text-sm">Змінити</summary>
            <ActionForm action={updateGoal} className="mt-2 flex flex-wrap items-end gap-3">
              <input type="hidden" name="id" value={goal.id} />
              <label className="text-muted text-sm">Назва<input name="name" defaultValue={goal.name} required maxLength={100} className="text-ink block w-56" /></label>
              <Conditions ds={ds} version={version} />
              <button className={secondary}>Зберегти</button>
              <p className="text-muted basis-full text-sm">Нові умови діятимуть із поточного періоду. Минулі лишаться за старими.</p>
            </ActionForm>
          </details>
        )}
        <ActionForm action={archiveGoal}><input type="hidden" name="id" value={goal.id} /><button className={quiet}>В архів</button></ActionForm>
      </div>
    </article>
  );
}

function Conditions({ ds, version }: { ds: Dataset; version?: GoalVersion }) {
  const lists = [...new Map(ds.tasks.filter((t) => !t.missing).map((t) => [t.projectId, t.projectName]))].sort((a, b) => a[1].localeCompare(b[1], "uk"));
  const tags = [...new Set(ds.tasks.flatMap((t) => t.tags))].sort();
  const value = version ? (version.scope === "all" ? "all" : `${version.scope}:${version.scopeValue}`) : "all";
  return (
    <>
      <label className="text-muted text-sm">Умова<select name="type" defaultValue={version?.type} className="text-ink block">{TYPES.map(([v, name]) => <option key={v} value={v}>{name}</option>)}</select></label>
      <label className="text-muted text-sm">Число<input name="target" type="number" min="0.5" step="0.5" max="1000" required defaultValue={version?.target} className="text-ink block w-24" /></label>
      <label className="text-muted text-sm">Для чого
        <select name="scope" defaultValue={value} className="text-ink block max-w-56">
          <option value="all">Усі задачі</option>
          <optgroup label="Сфери">{[...ds.spheres.values()].filter((s) => s.counted).map((s) => <option key={s.id} value={`sphere:${s.id}`}>{s.name}</option>)}</optgroup>
          <optgroup label="Списки">{lists.map(([id, name]) => <option key={id} value={`list:${id}`}>{name}</option>)}</optgroup>
          {tags.length > 0 && <optgroup label="Теги">{tags.map((t) => <option key={t} value={`tag:${t}`}>{t}</option>)}</optgroup>}
        </select>
      </label>
    </>
  );
}

function scopeName(ds: Dataset, v: GoalVersion): string {
  if (v.scope === "all") return "Усі задачі";
  if (v.scope === "sphere") return `Сфера «${ds.spheres.get(Number(v.scopeValue))?.name ?? "видалена"}»`;
  if (v.scope === "list") return `Список «${ds.tasks.find((t) => t.projectId === v.scopeValue)?.projectName ?? "невідомий"}»`;
  return `Тег «${v.scopeValue}»`;
}

const periodName = (goal: Goal, r: GoalResult) => (goal.period === "month" ? formatMonth(r.range.from) : `від ${formatDayShort(r.range.from)}`);

function historyHref({ version: v, range }: GoalResult): string {
  const kind = Date.parse(range.to) - Date.parse(range.from) === 7 * 86_400_000 ? "week" : "month";
  const set = v.type === "completed_count" ? "done" : v.type === "completion_rate" ? "settled" : "fact";
  return rowsHref(set, { query: `p=${kind}&d=${range.from}` }, v.scope === "all" ? {} : { [v.scope]: v.scopeValue! });
}
