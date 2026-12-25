"use client";

import { useActionState } from "react";
import type { ActionResult } from "../actions.ts";

/** Ручне призначення сфери: воно важливіше за всі правила. */
export function SphereSelect({ action, taskId, value, spheres, color }: {
  action: (previous: ActionResult, form: FormData) => Promise<ActionResult>;
  taskId: string;
  value: number | null;
  spheres: Array<{ id: number; name: string }>;
  color: string;
}) {
  const [result, submit, pending] = useActionState(action, null);
  return (
    <form action={submit} className="inline-flex items-center gap-2">
      <span aria-hidden className="size-2.5 rounded-sm" style={{ background: color }} />
      <input type="hidden" name="taskId" value={taskId} />
      <select key={value ?? ""} name="sphereId" defaultValue={value ?? ""} disabled={pending} aria-label="Сфера" className="max-w-40 py-1 text-sm" onChange={(e) => e.currentTarget.form!.requestSubmit()}>
        <option value="">{value === null ? "Без сфери" : "За правилами"}</option>
        {spheres.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
      </select>
      {result?.error && <span role="alert" className="text-bad text-sm">{result.error}</span>}
    </form>
  );
}
