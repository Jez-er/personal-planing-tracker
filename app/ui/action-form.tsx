"use client";

import { useActionState, type ReactNode } from "react";
import type { ActionResult } from "../actions.ts";

/** Форма серверної дії: показує результат і блокується на час надсилання. */
export function ActionForm({ action, children, className, confirm }: {
  action: (previous: ActionResult, form: FormData) => Promise<ActionResult>;
  children: ReactNode;
  className?: string;
  confirm?: string;
}) {
  const [result, submit, pending] = useActionState(action, null);
  return (
    <form action={submit} className={className} onSubmit={(e) => { if (confirm && !window.confirm(confirm)) e.preventDefault(); }}>
      <fieldset disabled={pending} className="contents">{children}</fieldset>
      {result?.error && <p role="alert" className="text-bad basis-full text-sm">{result.error}</p>}
      {result?.message && <p role="status" className="text-muted basis-full text-sm">{result.message}</p>}
    </form>
  );
}
