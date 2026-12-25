import type pg from "pg";
import { createDb, createPool, type Db } from "../src/db/client.ts";

// Під час розробки модулі перезавантажуються, а пул має лишатися один.
const store = globalThis as { plannerPool?: pg.Pool; plannerDb?: Db };
export const getPool = (): pg.Pool => (store.plannerPool ??= createPool());
export const getDb = (): Db => (store.plannerDb ??= createDb(getPool()));
