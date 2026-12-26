import { PGlite } from "@electric-sql/pglite";
import path from "node:path";
import { SCHEMA } from "./schema";
import { migrate, seedIfEmpty } from "./seed";
import { clearCache } from "./cache";

// Local: embedded Postgres (PGlite) stored in C:\AshokaRolls\data\pgdata.
// Hosted: swap this file's client for Supabase/Postgres via DATABASE_URL; all SQL is plain Postgres.
type G = typeof globalThis & { __db?: Promise<PGlite> };
const g = globalThis as G;

async function open(): Promise<PGlite> {
  const dir = process.env.PGDATA_DIR ?? path.resolve(process.cwd(), "..", "data", "pgdata");
  const db = new PGlite(dir);
  await db.waitReady;
  await db.exec(SCHEMA);
  await seedIfEmpty(db);
  await migrate(db);
  return db;
}

export function getDb(): Promise<PGlite> {
  if (!g.__db) g.__db = open();
  return g.__db;
}

const WRITE = /^\s*(insert|update|delete|truncate|alter|create|drop)\b/i;
// writes to these tables never change the numbers the dashboard caches (mail text, logs, settings, AI reads), so they leave the cache alone;
// otherwise the 3-minute mail check would empty it every time
const QUIET = /^\s*(insert\s+into|update|delete\s+from)\s+(emails|email_attachments|activity|automap_log|mail_reads|mail_triage|drawing_reads|match_log|settings|mail_label_state2|mail_action_done|mail_ai_read|mail_guess_unlinked|enquiry_costings|costing_versions|costing_version_history)\b/i;
const clears = (sql: string) => WRITE.test(sql) && !QUIET.test(sql);

export async function query<T = Record<string, unknown>>(sql: string, params: unknown[] = []): Promise<T[]> {
  if (clears(sql)) clearCache();
  const db = await getDb();
  const res = await db.query<T>(sql, params);
  return res.rows;
}

export async function one<T = Record<string, unknown>>(sql: string, params: unknown[] = []): Promise<T | undefined> {
  return (await query<T>(sql, params))[0];
}

export async function run(sql: string, params: unknown[] = []): Promise<void> {
  if (clears(sql)) clearCache();
  const db = await getDb();
  await db.query(sql, params);
}
