"use client";

import { useEffect, useState } from "react";
import { pluralTasks } from "../../src/format.ts";
import { addRule, previewRule } from "../actions.ts";
import { ActionForm } from "./action-form.tsx";
import { secondary } from "./buttons.ts";

const KINDS = [["title", "Назва містить"], ["tag", "Тег"], ["column", "Колонка"], ["list", "Список"]] as const;

/** Нове правило. Одразу показує, скільки задач йому відповідає. */
export function RuleForm({ spheres, options }: { spheres: Array<{ id: number; name: string }>; options: Record<"tag" | "column" | "list", string[]> }) {
  const [kind, setKind] = useState<(typeof KINDS)[number][0]>("title");
  const [value, setValue] = useState("");
  const [count, setCount] = useState<number | null>(null);

  useEffect(() => {
    let stale = false;
    const timer = setTimeout(async () => {
      const n = await previewRule({ kind, value }).catch(() => null);
      if (!stale) setCount(n);
    }, 300);
    return () => { stale = true; clearTimeout(timer); };
  }, [kind, value]);

  return (
    <ActionForm action={addRule} className="flex flex-wrap items-end gap-3">
      <label className="text-muted text-sm">Умова<select name="kind" value={kind} onChange={(e) => setKind(e.target.value as typeof kind)} className="text-ink block">{KINDS.map(([v, name]) => <option key={v} value={v}>{name}</option>)}</select></label>
      <label className="text-muted text-sm">Значення<input name="value" required maxLength={100} value={value} onChange={(e) => setValue(e.target.value)} list="rule-options" className="text-ink block w-56" /></label>
      <datalist id="rule-options">{kind !== "title" && options[kind].map((o) => <option key={o} value={o} />)}</datalist>
      <label className="text-muted text-sm">Сфера<select name="sphereId" required className="text-ink block">{spheres.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select></label>
      <button className={secondary}>Додати правило</button>
      <span className="text-muted pb-1.5 text-sm" aria-live="polite">{value.trim() && count !== null && `Відповідає: ${pluralTasks(count)}`}</span>
    </ActionForm>
  );
}
