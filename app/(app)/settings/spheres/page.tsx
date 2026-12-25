import { asc } from "drizzle-orm";
import { sphereRules } from "../../../../src/db/schema.ts";
import { pluralTasks } from "../../../../src/format.ts";
import { compileRule, createMatcher, type RuleKind } from "../../../../src/spheres/match.ts";
import { addSphere, deleteRule, deleteSphere, importSpheres, raiseRule, updateSphere } from "../../../actions.ts";
import { getDataset } from "../../../context.ts";
import { getDb } from "../../../db.ts";
import { ActionForm } from "../../../ui/action-form.tsx";
import { quiet, secondary } from "../../../ui/buttons.ts";
import { Empty, PageTitle, Row, Section, sphereColor, Swatch, Table, TextLink } from "../../../ui/kit.tsx";
import { RuleForm } from "../../../ui/rule-form.tsx";

const KINDS: Array<[RuleKind, string]> = [["title", "Назва містить"], ["tag", "Тег"], ["column", "Колонка"], ["list", "Список"]];

export default async function SpheresPage() {
  const ds = await getDataset();
  const rules = await getDb().select().from(sphereRules).orderBy(asc(sphereRules.position), asc(sphereRules.id));
  const tasks = ds.tasks.filter((t) => !t.missing);
  const match = createMatcher(rules);
  const wins = new Map<number, number>();
  for (const t of tasks) {
    const rule = match(t);
    if (rule) wins.set(rule.id, (wins.get(rule.id) ?? 0) + 1);
  }
  const spheres = [...ds.spheres.values()];
  const sizes = new Map<number | null, number>();
  for (const t of tasks) sizes.set(t.sphereId, (sizes.get(t.sphereId) ?? 0) + 1);
  const unique = (values: Array<string | null>) => [...new Set(values.filter((v): v is string => Boolean(v)))].sort((a, b) => a.localeCompare(b, "uk"));

  return (
    <>
      <PageTitle title="Сфери та правила" note={<>Без сфери: {pluralTasks(sizes.get(null) ?? 0)}. <TextLink href="/settings/unassigned">Розібрати</TextLink></>} />

      <Section title="Сфери" note="Якщо зняти «Рахувати», задачі сфери не входять у жодну метрику й не забирають час в інших блоків.">
        <ul className="border-line divide-y border-y *:border-line">
          {spheres.map((s) => (
            <li key={s.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 py-2">
              <Swatch color={sphereColor(s)} />
              <ActionForm action={updateSphere} className="flex flex-wrap items-center gap-3">
                <input type="hidden" name="id" value={s.id} />
                <input name="name" defaultValue={s.name} required maxLength={60} aria-label="Назва сфери" className="w-52" />
                <label className="flex items-center gap-1.5 text-sm"><input type="checkbox" name="counted" defaultChecked={s.counted} />Рахувати</label>
                <button className={quiet}>Зберегти</button>
              </ActionForm>
              <span className="text-muted ml-auto text-sm">{pluralTasks(sizes.get(s.id) ?? 0)}</span>
              <ActionForm action={deleteSphere} confirm={`Видалити сферу «${s.name}» разом з її правилами?`}><input type="hidden" name="id" value={s.id} /><button className={quiet}>Видалити</button></ActionForm>
            </li>
          ))}
        </ul>
        <ActionForm action={addSphere} className="mt-4 flex flex-wrap items-center gap-3">
          <input name="name" required maxLength={60} placeholder="Назва нової сфери" aria-label="Назва нової сфери" /><button className={secondary}>Додати сферу</button>
        </ActionForm>
      </Section>

      <Section title="Нове правило" note="У назві шукається ціле слово без урахування регістру. Зірочка дозволяє будь-яке закінчення: «поїздк*» знайде «поїздка» і «поїздку». Для списку, тегу й колонки потрібен повний збіг або зірочка в кінці.">
        {spheres.length ? <RuleForm spheres={spheres.map(({ id, name }) => ({ id, name }))} options={{ tag: unique(tasks.flatMap((t) => t.tags)), column: unique(tasks.map((t) => t.columnName)), list: unique(tasks.map((t) => t.projectName)) }} /> : <Empty>Спершу додай сферу.</Empty>}
      </Section>

      <Section title="Правила" note="Перевіряються згори вниз, перше збігання перемагає. Ручне призначення важливіше за всі правила. «Діє» — скільки задач правило справді розподіляє, «Відповідає» — скільки могло б.">
        {rules.length === 0 ? <Empty>Правил ще немає.</Empty> : (
          <Table head={["Умова", "Сфера", "Діє", "Відповідає", ""]}>
            {KINDS.flatMap(([kind, name]) => rules.filter((r) => r.kind === kind).map((r, i) => {
              const test = compileRule(r);
              return <Row key={r.id} cells={[
                <span key="v"><span className="text-muted">{name}:</span> {r.value}</span>, ds.spheres.get(r.sphereId)?.name, wins.get(r.id) ?? 0, tasks.filter(test).length,
                <span key="a" className="inline-flex">
                  {i > 0 && <ActionForm action={raiseRule}><input type="hidden" name="id" value={r.id} /><button className={quiet} aria-label={`Підняти правило «${r.value}»`}>Вище</button></ActionForm>}
                  <ActionForm action={deleteRule}><input type="hidden" name="id" value={r.id} /><button className={quiet} aria-label={`Видалити правило «${r.value}»`}>Видалити</button></ActionForm>
                </span>,
              ]} />;
            }))}
          </Table>
        )}
      </Section>

      <Section title="Файл правил" note="Імпорт додає сфери й правила, яких ще немає, і нічого не видаляє.">
        <div className="flex flex-wrap items-center gap-3">
          <a className={secondary} href="/api/export?format=spheres" download>Експортувати</a>
          <ActionForm action={importSpheres} className="flex flex-wrap items-center gap-3"><input type="file" name="file" accept="application/json,.json" required aria-label="Файл правил" /><button className={secondary}>Імпортувати</button></ActionForm>
        </div>
      </Section>
    </>
  );
}
