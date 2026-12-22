import { PGlite } from "@electric-sql/pglite";
import { Pool, type PoolClient, type QueryResultRow } from "pg";
import path from "node:path";
import { SCHEMA } from "./schema";
import { migrate, seedIfEmpty } from "./seed";
import { clearCache } from "./cache";

export interface DbConnection {
  query<T = Record<string, unknown>>(
    sql: string,
    params?: unknown[],
  ): Promise<{ rows: T[]; affectedRows?: number; rowCount?: number | null }>;
}

export interface Database extends DbConnection {
  transaction<T>(callback: (tx: DbConnection) => Promise<T>): Promise<T>;
  close(): Promise<void>;
}

class LocalDatabase implements Database {
  constructor(private readonly client: PGlite) {}

  async query<T = Record<string, unknown>>(sql: string, params: unknown[] = []) {
    const result = await this.client.query<T>(sql, params);
    return result;
  }

  transaction<T>(callback: (tx: DbConnection) => Promise<T>): Promise<T> {
    return this.client.transaction((tx) => callback(tx));
  }

  async close() {
    await this.client.close();
  }
}

class NeonDatabase implements Database {
  constructor(
    private readonly pool: Pool,
    private readonly statementTimeout: number,
    private readonly lockTimeout: number,
  ) {}

  private async withTransaction<T>(callback: (client: PoolClient) => Promise<T>): Promise<T> {
    const client = await this.pool.connect();
    try {
      await client.query("BEGIN");
      await client.query(
        "SELECT set_config('statement_timeout', $1, true), set_config('lock_timeout', $2, true)",
        [`${this.statementTimeout}ms`, `${this.lockTimeout}ms`],
      );
      const result = await callback(client);
      await client.query("COMMIT");
      return result;
    } catch (error) {
      try {
        await client.query("ROLLBACK");
      } catch (rollbackError) {
        console.error("Database transaction rollback failed", rollbackError);
      }
      throw error;
    } finally {
      client.release();
    }
  }

  query<T = Record<string, unknown>>(sql: string, params: unknown[] = []) {
    return this.withTransaction(async (client) => {
      const result = await client.query<T & QueryResultRow>(sql, params);
      return { rows: result.rows, affectedRows: result.rowCount ?? 0, rowCount: result.rowCount };
    });
  }

  transaction<T>(callback: (tx: DbConnection) => Promise<T>): Promise<T> {
    return this.withTransaction((client) => callback(client));
  }

  async close() {
    await this.pool.end();
  }
}

type G = typeof globalThis & { __db?: Promise<Database> };
const g = globalThis as G;

function isCliScript(): boolean {
  return process.argv.some((arg) => /[/\\]scripts[/\\]/i.test(arg));
}

function shouldUseNeon(): boolean {
  if (isCliScript()) {
    if (process.env.ASHOKA_DB_TARGET === "neon") {
      throw new Error("Shared-adapter CLI scripts are local-only. Use the dedicated migration utility for Neon operations.");
    }
    return false;
  }
  if (process.env.ASHOKA_DB_TARGET === "local") return false;
  if (process.env.ASHOKA_DB_TARGET === "neon") return true;
  return Boolean(process.env.DATABASE_URL);
}

async function open(): Promise<Database> {
  if (shouldUseNeon()) {
    const connectionString = process.env.DATABASE_URL;
    if (!connectionString) throw new Error("DATABASE_URL is required when ASHOKA_DB_TARGET=neon.");
    const poolMax = Number.parseInt(process.env.DB_POOL_MAX ?? "5", 10);
    if (!Number.isInteger(poolMax) || poolMax < 1 || poolMax > 20) {
      throw new Error("DB_POOL_MAX must be an integer between 1 and 20.");
    }
    const statementTimeout = Number.parseInt(process.env.DB_STATEMENT_TIMEOUT_MS ?? "60000", 10);
    const lockTimeout = Number.parseInt(process.env.DB_LOCK_TIMEOUT_MS ?? "10000", 10);
    if (!Number.isInteger(statementTimeout) || statementTimeout < 1000 || statementTimeout > 300000 ||
        !Number.isInteger(lockTimeout) || lockTimeout < 1000 || lockTimeout > 60000) {
      throw new Error("DB_STATEMENT_TIMEOUT_MS must be 1000-300000 ms and DB_LOCK_TIMEOUT_MS must be 1000-60000 ms.");
    }
    const pool = new Pool({
      connectionString,
      max: poolMax,
      connectionTimeoutMillis: 10000,
      idleTimeoutMillis: 30000,
      application_name: "ashoka-rolls-app",
    });
    pool.on("error", (error) => console.error("Unexpected idle Neon database client error", error));
    const schemaTable = await pool.query<{ present: string | null }>(
      "SELECT to_regclass('public.app_schema_migrations')::text AS present",
    );
    if (!schemaTable.rows[0]?.present) {
      await pool.end();
      throw new Error("Neon schema is not initialized. Run scripts/initialize-neon-schema.ts --confirm-empty-target for a blank database, or scripts/migrate-local-to-neon.ts to copy local data.");
    }
    const version = await pool.query(
      "SELECT version FROM app_schema_migrations WHERE version=1",
    );
    if (version.rowCount !== 1) {
      await pool.end();
      throw new Error("Neon schema version 1 is not applied. Run the appropriate Neon schema initialization or migration script before starting the hosted app.");
    }
    return new NeonDatabase(pool, statementTimeout, lockTimeout);
  }

  if (process.env.NODE_ENV === "production" && process.env.ASHOKA_DB_TARGET !== "local" && !isCliScript()) {
    throw new Error("Hosted production requires DATABASE_URL. Set ASHOKA_DB_TARGET=local only for an intentional local build.");
  }
  const dir = process.env.PGDATA_DIR ?? path.resolve(process.cwd(), "..", "data", "pgdata");
  const client = new PGlite(dir);
  await client.waitReady;
  await client.exec(SCHEMA);
  await seedIfEmpty(client);
  await migrate(client);
  return new LocalDatabase(client);
}

export function getDb(): Promise<Database> {
  if (!g.__db) g.__db = open();
  return g.__db;
}

export async function closeDb(): Promise<void> {
  if (!g.__db) return;
  const db = await g.__db;
  delete g.__db;
  await db.close();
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
