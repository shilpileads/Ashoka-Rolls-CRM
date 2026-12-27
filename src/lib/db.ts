import fs from "node:fs";
import path from "node:path";
import { PGlite } from "@electric-sql/pglite";
import { Pool, type PoolClient, type QueryResultRow } from "pg";
import { SCHEMA } from "./schema";
import { migrate, seedIfEmpty } from "./seed";
import { clearCache } from "./cache";

export interface DbResult<T> {
  rows: T[];
  affectedRows: number;
  rowCount: number | null;
}

export interface DbSession {
  query<T = Record<string, unknown>>(sql: string, params?: unknown[]): Promise<DbResult<T>>;
}

export interface DbConnection extends DbSession {
  exec(sql: string): Promise<void>;
  transaction<T>(callback: (tx: DbSession) => Promise<T>, options?: { readOnly?: boolean }): Promise<T>;
}

type G = typeof globalThis & { __db?: Promise<DbConnection> };
const g = globalThis as G;

const resultOf = <T>(result: { rows: T[]; affectedRows?: number; rowCount?: number }): DbResult<T> => ({
  rows: result.rows,
  affectedRows: result.affectedRows ?? result.rowCount ?? 0,
  rowCount: result.rowCount ?? result.affectedRows ?? 0,
});

function pgSession(client: Pool | PoolClient): DbSession {
  return {
    async query<T = Record<string, unknown>>(sql: string, params: unknown[] = []) {
      const result = await client.query<T & QueryResultRow>(sql, params);
      return { rows: result.rows, affectedRows: result.rowCount ?? 0, rowCount: result.rowCount };
    },
  };
}

function pgConnection(pool: Pool, statementTimeout: number, lockTimeout: number): DbConnection {
  return {
    ...pgSession(pool),
    async exec(sql) {
      await pool.query(sql);
    },
    async transaction<T>(callback: (tx: DbSession) => Promise<T>, options?: { readOnly?: boolean }) {
      const client = await pool.connect();
      try {
        await client.query(options?.readOnly ? "BEGIN READ ONLY" : "BEGIN");
        await client.query("SELECT set_config('statement_timeout', $1, true)", [`${statementTimeout}ms`]);
        await client.query("SELECT set_config('lock_timeout', $1, true)", [`${lockTimeout}ms`]);
        const value = await callback(pgSession(client));
        await client.query("COMMIT");
        return value;
      } catch (error) {
        try {
          await client.query("ROLLBACK");
        } catch (rollbackError) {
          console.error("Could not roll back database transaction", rollbackError);
        }
        throw error;
      } finally {
        client.release();
      }
    },
  };
}

function setting(name: string, fallback: number): number {
  const raw = process.env[name];
  if (raw === undefined || raw.trim() === "") return fallback;
  const value = Number(raw);
  if (!Number.isSafeInteger(value) || value <= 0) throw new Error(`${name} must be a positive integer.`);
  return value;
}

async function openNeon(): Promise<DbConnection> {
  const connectionString = process.env.DATABASE_URL;
  if (!connectionString) throw new Error("DATABASE_URL is required when ASHOKA_DB_TARGET=neon.");
  const statementTimeout = setting("DB_STATEMENT_TIMEOUT_MS", 60_000);
  const lockTimeout = setting("DB_LOCK_TIMEOUT_MS", 10_000);

  const pool = new Pool({
    connectionString,
    max: setting("DB_POOL_MAX", 5),
    connectionTimeoutMillis: 10_000,
    query_timeout: statementTimeout,
    application_name: "ashoka-rolls-crm",
  });
  pool.on("error", (error) => console.error("Unexpected idle Neon database connection error", error));

  let client: PoolClient | undefined;
  try {
    client = await pool.connect();
    await client.query("BEGIN");
    await client.query("SELECT pg_advisory_xact_lock(74120501)");
    await client.query("SELECT set_config('statement_timeout', $1, true)", [`${statementTimeout}ms`]);
    await client.query("SELECT set_config('lock_timeout', $1, true)", [`${lockTimeout}ms`]);

    const { rows } = await client.query<{ version: number | null }>(
      "SELECT max(version) AS version FROM app_schema_migrations",
    );
    let version = rows[0]?.version ?? null;
    if (version === 1) {
      await client.query("ALTER TABLE payments ADD COLUMN IF NOT EXISTS confirm_mail text");
      await client.query("INSERT INTO app_schema_migrations(version) VALUES (2) ON CONFLICT DO NOTHING");
      version = 2;
    }
    if (version !== 2) {
      throw new Error("The configured Neon database is not initialized at supported schema version 2; initialize or migrate its schema before starting the app.");
    }
    await client.query("COMMIT");
  } catch (error) {
    if (client) {
      try {
        await client.query("ROLLBACK");
      } catch (rollbackError) {
        console.error("Could not roll back Neon schema migration", rollbackError);
      }
      client.release();
    }
    await pool.end();
    throw error;
  }
  client?.release();

  return pgConnection(pool, statementTimeout, lockTimeout);
}

async function openLocal(): Promise<DbConnection> {
  const dir = path.resolve(process.env.PGDATA_DIR ?? path.resolve(process.cwd(), "..", "data", "pgdata"));
  fs.mkdirSync(path.dirname(dir), { recursive: true });
  const db = new PGlite(dir);
  await db.waitReady;
  await db.exec(SCHEMA);
  await seedIfEmpty(db);
  await migrate(db);

  return {
    async query<T = Record<string, unknown>>(sql: string, params: unknown[] = []) {
      return resultOf(await db.query<T>(sql, params));
    },
    async exec(sql) {
      await db.exec(sql);
    },
    async transaction<T>(callback: (tx: DbSession) => Promise<T>, options?: { readOnly?: boolean }) {
      return db.transaction(async (tx) => {
        if (options?.readOnly) await tx.query("SET TRANSACTION READ ONLY");
        return callback({
          async query<R = Record<string, unknown>>(sql: string, params: unknown[] = []) {
            return resultOf(await tx.query<R>(sql, params));
          },
        });
      });
    },
  };
}

async function open(): Promise<DbConnection> {
  const configuredTarget = process.env.ASHOKA_DB_TARGET?.trim();
  if (process.env.NODE_ENV === "production" && configuredTarget && configuredTarget !== "neon") {
    throw new Error("Hosted production must use ASHOKA_DB_TARGET=neon.");
  }
  const target = process.env.NODE_ENV === "production" ? "neon" : configuredTarget || "local";
  if (target === "neon") {
    const entry = path.resolve(process.argv[1] ?? "").toLowerCase().split(path.sep);
    if (entry.includes("scripts")) throw new Error("Scripts using the shared database adapter are local-only; use a dedicated guarded Neon script instead.");
    return openNeon();
  }
  if (target !== "local") throw new Error("ASHOKA_DB_TARGET must be either local or neon.");
  return openLocal();
}

export function getDb(): Promise<DbConnection> {
  if (!g.__db) {
    g.__db = open().catch((error) => {
      g.__db = undefined;
      throw error;
    });
  }
  return g.__db;
}

const WRITE = /^\s*(insert|update|delete|truncate|alter|create|drop)\b/i;
// writes to these tables never change the numbers the dashboard caches (mail text, logs, settings, AI reads), so they leave the cache alone;
// otherwise the 3-minute mail check would empty it every time
const QUIET = /^\s*(insert\s+into|update|delete\s+from)\s+(emails|email_attachments|activity|automap_log|mail_reads|mail_triage|drawing_reads|match_log|settings|mail_label_state2|mail_action_done|mail_ai_read|mail_guess_unlinked|enquiry_costings|costing_versions|costing_version_history)\b/i;
const clears = (sql: string) => WRITE.test(sql) && !QUIET.test(sql);

export async function query<T = Record<string, unknown>>(sql: string, params: unknown[] = []): Promise<T[]> {
  if (clears(sql)) clearCache();
  return (await getDb()).query<T>(sql, params).then((result) => result.rows);
}

export async function one<T = Record<string, unknown>>(sql: string, params: unknown[] = []): Promise<T | undefined> {
  return (await query<T>(sql, params))[0];
}

export async function run(sql: string, params: unknown[] = []): Promise<void> {
  if (clears(sql)) clearCache();
  await (await getDb()).query(sql, params);
}
