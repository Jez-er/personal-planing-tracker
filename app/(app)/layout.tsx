import type { ReactNode } from "react";
import { formatDateTime } from "../../src/format.ts";
import { loadSyncState } from "../../src/queries/status.ts";
import { requestSync } from "../actions.ts";
import { getDb } from "../db.ts";
import { AutoRefresh } from "../ui/auto-refresh.tsx";
import { secondary } from "../ui/buttons.ts";
import { TextLink } from "../ui/kit.tsx";
import { Nav } from "../ui/nav.tsx";

export const dynamic = "force-dynamic";

export default async function AppLayout({ children }: { children: ReactNode }) {
  const state = await loadSyncState(getDb(), new Date());
  return (
    <>
      <div className="border-line bg-card border-b">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center gap-x-6 gap-y-2 px-4 py-2 sm:px-8">
          <Nav modules={state.hasFocus || state.hasHabits} />
          <form action={requestSync} className="ml-auto flex items-center gap-3 text-sm">
            <span className="text-muted">{state.lastSuccess ? `Оновлено ${formatDateTime(state.lastSuccess)}` : "Ще не оновлювалося"}</span>
            <button disabled={state.busy} className={secondary}>{state.busy ? "Оновлюється…" : "Оновити"}</button>
          </form>
        </div>
      </div>
      {state.busy && <AutoRefresh everyMs={3_000} />}
      <main className="mx-auto max-w-6xl px-4 py-8 sm:px-8">
        {state.problem && (
          <p role="alert" className="border-bad text-bad bg-card mb-6 rounded-md border px-4 py-3">
            {state.problem} {state.lastSuccess && "Показано попередні дані."} <TextLink href="/settings/sync">Стан синхронізації</TextLink>
          </p>
        )}
        {children}
      </main>
    </>
  );
}
