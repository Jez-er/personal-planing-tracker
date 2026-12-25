import { formatDay, pluralTasks } from "../../../../src/format.ts";
import { countedTasks, groupBy } from "../../../../src/metrics/model.ts";
import { scheduledDay } from "../../../../src/metrics/planning.ts";
import { addRule, assignSphere } from "../../../actions.ts";
import { getDataset } from "../../../context.ts";
import { ActionForm } from "../../../ui/action-form.tsx";
import { Empty, PageTitle, TextLink } from "../../../ui/kit.tsx";

const PER_LIST = 50;

export default async function UnassignedPage() {
  const ds = await getDataset();
  const tasks = countedTasks(ds).filter((t) => t.sphereId === null);
  const lists = [...groupBy(tasks, (t) => t.projectId).values()].sort((a, b) => b.length - a.length);
  const spheres = [...ds.spheres.values()];
  const button = "border-line bg-card hover:border-accent rounded-md border px-2 py-0.5 text-sm";
  return (
    <>
      <PageTitle title="Без сфери" note={`${pluralTasks(tasks.length)}. Вибери сферу для всього списку, і вона діятиме на майбутні задачі теж, або для окремої задачі.`}><TextLink href="/settings/spheres">Усі правила</TextLink></PageTitle>
      {lists.length === 0 && <p className="mt-6"><Empty>Усі задачі розподілено.</Empty></p>}
      {lists.map((rows) => {
        const { projectId, projectName } = rows[0]!;
        return (
          <section key={projectId} className="mt-8" aria-label={projectName}>
            <h2 className="text-lg font-semibold">{projectName} <span className="text-muted font-normal">{rows.length}</span></h2>
            <ActionForm action={addRule} className="mt-2 flex flex-wrap items-center gap-1.5">
              <input type="hidden" name="kind" value="list" /><input type="hidden" name="value" value={projectName} />
              <span className="text-muted text-sm">Увесь список:</span>
              {spheres.map((s) => <button key={s.id} name="sphereId" value={s.id} className={button}>{s.name}</button>)}
            </ActionForm>
            <details className="mt-2">
              <summary className="text-accent cursor-pointer text-sm">Окремі задачі</summary>
              <ul className="border-line mt-2 divide-y border-y *:border-line">
                {[...rows].sort((a, b) => ((scheduledDay(b) ?? "") > (scheduledDay(a) ?? "") ? 1 : -1)).slice(0, PER_LIST).map((t) => (
                  <li key={t.id} className="py-2">
                    <p>{t.title || "Без назви"} <span className="text-muted text-sm">{scheduledDay(t) ? formatDay(scheduledDay(t)!) : "без дати"}</span></p>
                    <ActionForm action={assignSphere} className="mt-1 flex flex-wrap gap-1.5">
                      <input type="hidden" name="taskId" value={t.id} />{spheres.map((s) => <button key={s.id} name="sphereId" value={s.id} className={button}>{s.name}</button>)}
                    </ActionForm>
                  </li>
                ))}
              </ul>
              {rows.length > PER_LIST && <p className="text-muted mt-2 text-sm">Показано {PER_LIST} найновіших із {rows.length}.</p>}
            </details>
          </section>
        );
      })}
    </>
  );
}
