import Link from "next/link";
import { pluralTasks } from "../../../src/format.ts";
import { countedTasks } from "../../../src/metrics/model.ts";
import { saveSettings } from "../../actions.ts";
import { getDataset } from "../../context.ts";
import { ActionForm } from "../../ui/action-form.tsx";
import { primary, secondary } from "../../ui/buttons.ts";
import { PageTitle, Section } from "../../ui/kit.tsx";

export default async function SettingsPage() {
  const ds = await getDataset();
  const { settings } = ds;
  const unassigned = countedTasks(ds).filter((t) => t.sphereId === null).length;
  const link = "text-accent font-medium underline underline-offset-4";
  return (
    <>
      <PageTitle title="Налаштування" />
      <ul className="border-line mt-6 divide-y border-y *:border-line *:py-3">
        <li><Link className={link} href="/settings/spheres">Сфери та правила</Link><p className="text-muted text-sm">Яка задача до якої сфери належить</p></li>
        <li><Link className={link} href="/settings/unassigned">Без сфери</Link><p className="text-muted text-sm">{unassigned ? `Чекають розподілу: ${pluralTasks(unassigned)}` : "Усі задачі розподілено"}</p></li>
        <li><Link className={link} href="/settings/sync">Стан синхронізації</Link><p className="text-muted text-sm">Запуски, помилки, звірка з TickTick, перевірка API</p></li>
      </ul>

      <Section title="День і пороги">
        <ActionForm action={saveSettings} className="flex flex-wrap items-end gap-4">
          <label className="text-muted text-sm">Активний день від<input type="time" name="activeStart" defaultValue={settings.activeStart} required className="text-ink block" /></label>
          <label className="text-muted text-sm">до<input type="time" name="activeEnd" defaultValue={settings.activeEnd} required className="text-ink block" /></label>
          <label className="text-muted text-sm">Перевантаження понад, год<input type="number" name="overloadHours" min={1} max={24} step={0.5} defaultValue={settings.overloadHours} required className="text-ink block w-28" /></label>
          <label className="text-muted text-sm">Знімок ранкового плану о<input type="time" name="snapshotTime" defaultValue={settings.snapshotTime} required className="text-ink block" /></label>
          <button className={primary}>Зберегти</button>
        </ActionForm>
      </Section>

      <Section title="Експорт" note="Файли містять назви твоїх задач.">
        <div className="flex flex-wrap gap-2">
          <a className={secondary} href="/api/export?format=csv" download>Задачі, CSV</a>
          <a className={secondary} href="/api/export?format=json" download>Усі дані, JSON</a>
        </div>
      </Section>

      <Section title="Резервна копія" note="Уся база разом із журналом змін, ранковими планами й твоїми правками: цього в TickTick немає. Токена в копії немає. Як відновити, описано в README.">
        <a className={secondary} href="/api/backup" download>Завантажити копію</a>
      </Section>
    </>
  );
}
