"use client";

import { useOptimistic, useRef, useState, useTransition, type KeyboardEvent } from "react";
import { formatDuration } from "../../src/format.ts";
import { addUnplanned, confirmAll, removeUnplanned, resetActual, saveActual, saveComment, type ActionResult } from "../actions.ts";
import { ActionForm } from "./action-form.tsx";
import { primary, quiet, secondary } from "./buttons.ts";

export interface ReviewItem {
  taskId: string;
  title: string;
  time: string;
  color: string;
  sphere: string;
  planned: number;
  measured: number | null;
  /** Стан у TickTick: −1, 0 або 2. */
  status: number;
  future: boolean;
  state: "as_planned" | "adjusted" | "skipped" | null;
  minutes: number | null;
  comment: string;
}

interface Props {
  day: string;
  items: ReviewItem[];
  spheres: Array<{ id: number; name: string }>;
  extra: Array<{ id: number; title: string; minutes: number; removable: boolean; taskId: string | null; sphere: string }>;
  canAdd: boolean;
}

type Patch = { taskId: string; minutes: number | "plan" | null } | { taskId: string; reset: true } | { all: true };

const STEPS = [-30, -15, 15, 30];
const canConfirm = (i: ReviewItem) => i.state === null && !i.future && i.status !== -1;

function apply(items: ReviewItem[], patch: Patch): ReviewItem[] {
  return items.map((i) => {
    if ("all" in patch) return canConfirm(i) ? { ...i, state: "as_planned", minutes: i.planned } : i;
    if (i.taskId !== patch.taskId) return i;
    if ("reset" in patch) return { ...i, state: null, minutes: null };
    if (patch.minutes === null) return { ...i, state: "skipped", minutes: 0 };
    const minutes = patch.minutes === "plan" ? i.planned : patch.minutes;
    return { ...i, minutes, state: minutes === i.planned ? "as_planned" : "adjusted" };
  });
}

export function DayReview({ day, items: saved, spheres, extra, canAdd }: Props) {
  const [items, patchItems] = useOptimistic(saved, apply);
  const [, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [current, setCurrent] = useState(0);
  const rows = useRef<Array<HTMLLIElement | null>>([]);
  const open = items.filter(canConfirm).length;

  function send(patch: Patch, action: () => Promise<ActionResult>) {
    startTransition(async () => {
      patchItems(patch);
      try {
        setError((await action())?.error ?? null);
      } catch {
        setError("Не вдалося зберегти. Перевір, що застосунок працює, і спробуй ще раз.");
      }
    });
  }
  const set = (i: ReviewItem, minutes: number | "plan" | null) => send({ taskId: i.taskId, minutes }, () => saveActual({ taskId: i.taskId, day, minutes }));
  const base = (i: ReviewItem) => i.minutes ?? i.measured ?? i.planned;
  const shift = (i: ReviewItem, by: number) => set(i, Math.min(1440, Math.max(0, base(i) + by)));
  const reset = (i: ReviewItem) => send({ taskId: i.taskId, reset: true }, () => resetActual({ taskId: i.taskId, day }));
  const all = () => send({ all: true }, () => confirmAll({ day }));

  function focusRow(index: number) {
    const next = Math.max(0, Math.min(items.length - 1, index));
    setCurrent(next);
    rows.current[next]?.focus();
  }

  // event.code не залежить від розкладки, тому клавіші однакові для української й англійської.
  function onKey(e: KeyboardEvent, index: number) {
    if (e.target !== e.currentTarget || e.ctrlKey || e.metaKey || e.altKey) return;
    const item = items[index]!;
    const keys: Record<string, () => void> = {
      ArrowDown: () => focusRow(index + 1), ArrowUp: () => focusRow(index - 1),
      Enter: () => { set(item, "plan"); focusRow(index + 1); }, KeyX: () => { set(item, null); focusRow(index + 1); },
      ArrowLeft: () => shift(item, e.shiftKey ? -30 : -15), ArrowRight: () => shift(item, e.shiftKey ? 30 : 15),
      Backspace: () => reset(item), KeyA: all,
    };
    const run = item.future && !["ArrowDown", "ArrowUp", "KeyA"].includes(e.code) ? undefined : keys[e.code];
    if (!run) return;
    e.preventDefault();
    run();
  }

  return (
    <div>
      {error && <p role="alert" className="text-bad mb-3">{error}</p>}
      {items.length > 0 && (
        <div className="mb-3 flex flex-wrap items-center gap-x-4 gap-y-2">
          <button onClick={all} disabled={open === 0} className={primary}>{open ? `Підтвердити все як планував (${open})` : "Усе переглянуто"}</button>
          <p className="text-muted hidden text-sm sm:block">↑↓ рядок · Enter як планував · ←→ ±15 хв, із Shift ±30 · X не робив · A все</p>
        </div>
      )}
      <ul className="space-y-2" aria-label="Блоки дня">
        {items.map((i, index) => (
          <li key={i.taskId} ref={(el) => { rows.current[index] = el; }} tabIndex={index === current ? 0 : -1} onFocus={() => setCurrent(index)} onKeyDown={(e) => onKey(e, index)}
            className="border-line bg-card rounded-md border border-l-4 p-3" style={{ borderLeftColor: i.color }}>
            <div className="flex flex-wrap items-baseline justify-between gap-x-4">
              <p className="min-w-0 font-medium">{i.title}</p>
              <p className="text-muted text-sm tabular-nums">{i.time}, {i.sphere}</p>
            </div>
            <p className="mt-0.5 text-sm" data-testid="state">{describe(i)}</p>
            {!i.future && (
              <div className="mt-2 flex flex-wrap items-center gap-1.5">
                <button tabIndex={-1} onClick={() => set(i, "plan")} aria-pressed={i.state === "as_planned"} className={`${secondary} aria-pressed:border-accent aria-pressed:font-medium`}>Як планував</button>
                {STEPS.map((by) => <button key={by} tabIndex={-1} onClick={() => shift(i, by)} className={`${secondary} px-2 tabular-nums`} aria-label={`${by > 0 ? "Довше" : "Коротше"} на ${Math.abs(by)} хвилин`}>{by > 0 ? "+" : "−"}{Math.abs(by)}</button>)}
                <Minutes key={`${i.minutes}`} value={i.minutes} onSave={(m) => set(i, m)} />
                <button tabIndex={-1} onClick={() => set(i, null)} aria-pressed={i.state === "skipped"} className={`${secondary} aria-pressed:border-accent aria-pressed:font-medium`}>Не робив</button>
                {i.state && <button tabIndex={-1} onClick={() => reset(i)} className={quiet}>Скинути</button>}
                {i.state && (
                  <input key={i.comment} defaultValue={i.comment} maxLength={500} placeholder="Коментар" aria-label={`Коментар до «${i.title}»`} className="min-w-32 flex-1 text-sm"
                    onBlur={(e) => { const comment = e.target.value.trim(); if (comment !== i.comment) startTransition(async () => void (await saveComment({ taskId: i.taskId, day, comment }))); }} />
                )}
              </div>
            )}
          </li>
        ))}
      </ul>
      {items.length === 0 && <p className="text-muted">Блоків для огляду немає.</p>}

      {extra.length > 0 && (
        <ul className="mt-5 space-y-1" aria-label="Поза планом">
          {extra.map((a) => (
            <li key={a.id} className="flex items-baseline gap-3">
              <span>{a.title}</span><span className="text-muted text-sm">{a.sphere}{a.taskId && ", блоку цього дня вже немає"}</span><span className="ml-auto tabular-nums">{formatDuration(a.minutes)}</span>
              <button className={quiet} onClick={() => startTransition(async () => void (a.taskId ? await resetActual({ taskId: a.taskId, day }) : await removeUnplanned({ id: a.id })))}>Видалити</button>
            </li>
          ))}
        </ul>
      )}
      {canAdd && (
        <details className="mt-5">
          <summary className="text-accent cursor-pointer">Додати незаплановане заняття</summary>
          <ActionForm action={addUnplanned} className="mt-3 flex flex-wrap items-end gap-3">
            <input type="hidden" name="day" value={day} />
            <label className="text-muted grow text-sm">Що робив<input name="title" required maxLength={200} className="text-ink block w-full" /></label>
            <label className="text-muted text-sm">Хвилин<input name="minutes" type="number" min={1} max={1440} required className="text-ink block w-24" /></label>
            <label className="text-muted text-sm">Сфера
              <select name="sphereId" className="text-ink block"><option value="">Без сфери</option>{spheres.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select>
            </label>
            <button className={secondary}>Додати</button>
          </ActionForm>
        </details>
      )}
    </div>
  );
}

function Minutes({ value, onSave }: { value: number | null; onSave: (minutes: number) => void }) {
  const save = (input: HTMLInputElement) => {
    const minutes = Number(input.value);
    if (input.value !== "" && Number.isInteger(minutes) && minutes >= 0 && minutes <= 1440 && minutes !== value) onSave(minutes);
  };
  return (
    <input type="number" min={0} max={1440} defaultValue={value ?? ""} placeholder="хв" aria-label="Скільки хвилин насправді" className="w-20 text-sm"
      onBlur={(e) => save(e.target)} onKeyDown={(e) => { if (e.key === "Enter") save(e.currentTarget); }} />
  );
}

function describe(i: ReviewItem): string {
  const plan = `план ${formatDuration(i.planned)}`;
  if (i.state === "as_planned") return `✓ Як планував: ${formatDuration(i.minutes!)}`;
  if (i.state === "adjusted") return `✓ Насправді ${formatDuration(i.minutes!)}, ${plan}`;
  if (i.state === "skipped") return `✕ Не робив, ${plan}`;
  if (i.future) return `Ще триває або попереду, ${plan}`;
  if (i.measured !== null) return `Виміряно ${formatDuration(i.measured)}, ${plan}`;
  return `Не переглянуто, ${plan}, ${i.status === 2 ? "у TickTick завершено" : i.status === -1 ? "у TickTick скасовано" : "у TickTick не завершено"}`;
}
