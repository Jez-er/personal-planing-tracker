import { createDb, createPool, type Db } from "../src/db/client.ts";

// Під час розробки модулі перезавантажуються, а пул має лишатися один.
const store = globalThis as { plannerDb?: Db };
export const getDb = (): Db => (store.plannerDb ??= createDb(createPool()));
