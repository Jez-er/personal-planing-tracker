"use server";

import { revalidatePath } from "next/cache";
import { syncRuns } from "../src/db/schema.ts";
import { getDb } from "./db.ts";

/** Лише ставить запуск у чергу: виконує його worker, бо токен є тільки в нього. */
export async function requestSync(form: FormData): Promise<void> {
  const kind = form.get("kind") === "full" ? "full" : "partial";
  await getDb().insert(syncRuns).values({ kind, trigger: "manual", status: "queued", requestedAt: new Date() }).onConflictDoNothing();
  revalidatePath("/");
}
