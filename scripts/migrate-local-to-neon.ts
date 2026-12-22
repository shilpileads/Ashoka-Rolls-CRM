import { PGlite } from "@electric-sql/pglite";
import { Pool, type PoolClient } from "pg";
import path from "node:path";
import { SCHEMA } from "../src/lib/schema";

const BATCH_SIZE = 200;
const quoteIdent = (value: string) => `"${value.replace(/"/g, '""')}"`;
const tableRef = (name: string) => `public.${quoteIdent(name)}`;

interface TableRow { table_name: string }
interface ColumnRow { column_name: string; udt_name: string; is_nullable: string }
interface CountRow { n: string }
interface ForeignKeyRow { table_name: string; foreign_table: string }

function orderedTables(tables: string[], foreignKeys: ForeignKeyRow[]): string[] {
  const remaining = new Set(tables);
  const dependencies = new Map<string, Set<string>>(tables.map((table) => [table, new Set()]));
  for (const fk of foreignKeys) {
    if (fk.table_name !== fk.foreign_table && dependencies.has(fk.table_name) && remaining.has(fk.foreign_table)) {
      dependencies.get(fk.table_name)!.add(fk.foreign_table);
    }
  }
  const ordered: string[] = [];
  while (remaining.size) {
    const ready = [...remaining].filter((table) => [...dependencies.get(table)!].every((dep) => !remaining.has(dep))).sort();
    if (!ready.length) throw new Error(`Foreign-key cycle prevents a safe table copy: ${[...remaining].join(", ")}`);
    for (const table of ready) {
      ordered.push(table);
      remaining.delete(table);
    }
  }
  return ordered;
}

async function copyBatch(client: PoolClient, table: string, columns: string[], rows: Record<string, unknown>[]) {
  if (!rows.length) return;
  const values: unknown[] = [];
  const tuples = rows.map((row) => {
    const fields = columns.map((column) => {
      values.push(row[column]);
      return `$${values.length}`;
    });
    return `(${fields.join(",")})`;
  });
  const sql = `INSERT INTO ${tableRef(table)} (${columns.map(quoteIdent).join(",")}) VALUES ${tuples.join(",")}`;
  await client.query("BEGIN");
  try {
    await client.query(sql, values);
    await client.query("COMMIT");
  } catch (error) {
    try {
      await client.query("ROLLBACK");
    } catch (rollbackError) {
      console.error("Could not roll back a failed migration batch", rollbackError);
    }
    throw error;
  }
}

async function main() {
  if (!process.argv.includes("--confirm-empty-target")) {
    throw new Error("Refusing to run without --confirm-empty-target. Verify that DATABASE_URL points to a new, empty Neon database.");
  }
  const connectionString = process.env.DATABASE_URL;
  if (!connectionString) throw new Error("DATABASE_URL is required.");
  const sourceDir = process.env.PGDATA_DIR ?? path.resolve(process.cwd(), "..", "data", "pgdata");
  const source = new PGlite(sourceDir);
  const target = new Pool({
    connectionString,
    max: 1,
    connectionTimeoutMillis: 10000,
    options: "-c statement_timeout=0 -c lock_timeout=30000",
    application_name: "ashoka-local-to-neon-migration",
  });

  try {
    await source.waitReady;
    await source.exec(SCHEMA);

    const existing = await target.query<{ tablename: string }>(
      "SELECT tablename FROM pg_tables WHERE schemaname='public' ORDER BY tablename",
    );
    if (existing.rows.length) {
      throw new Error(`Target database is not empty (found ${existing.rows.length} public tables). Use a new empty Neon database; this script never clears a target.`);
    }

    await target.query(SCHEMA);
    const sourceTables = await source.query<TableRow>(
      "SELECT table_name FROM information_schema.tables WHERE table_schema='public' AND table_type='BASE TABLE' ORDER BY table_name",
    );
    const tables = sourceTables.rows.map((row) => row.table_name).filter((table) => table !== "app_schema_migrations");
    const targetTables = await target.query<TableRow>(
      "SELECT table_name FROM information_schema.tables WHERE table_schema='public' AND table_type='BASE TABLE' ORDER BY table_name",
    );
    const targetTableNames = targetTables.rows.map((row) => row.table_name).filter((table) => table !== "app_schema_migrations");
    if (JSON.stringify([...tables].sort()) !== JSON.stringify([...targetTableNames].sort())) {
      throw new Error("Source and target table lists differ. No business rows have been copied.");
    }
    const foreignKeys = await source.query<ForeignKeyRow>(
      `SELECT tc.table_name, ccu.table_name AS foreign_table
       FROM information_schema.table_constraints tc
       JOIN information_schema.key_column_usage kcu
         ON tc.constraint_name=kcu.constraint_name AND tc.constraint_schema=kcu.constraint_schema
       JOIN information_schema.constraint_column_usage ccu
         ON ccu.constraint_name=tc.constraint_name AND ccu.constraint_schema=tc.constraint_schema
       WHERE tc.constraint_type='FOREIGN KEY' AND tc.constraint_schema='public'`,
    );
    const ordered = orderedTables(tables, foreignKeys.rows);
    const sourceCounts = new Map<string, number>();
    const columnsByTable = new Map<string, string[]>();

    for (const table of ordered) {
      const sourceColumns = await source.query<ColumnRow>(
        "SELECT column_name, udt_name, is_nullable FROM information_schema.columns WHERE table_schema='public' AND table_name=$1 ORDER BY ordinal_position",
        [table],
      );
      const targetColumns = await target.query<ColumnRow>(
        "SELECT column_name, udt_name, is_nullable FROM information_schema.columns WHERE table_schema='public' AND table_name=$1 ORDER BY ordinal_position",
        [table],
      );
      if (JSON.stringify(sourceColumns.rows) !== JSON.stringify(targetColumns.rows)) {
        throw new Error(`Column schema mismatch in ${table}. No business rows have been copied.`);
      }
      columnsByTable.set(table, sourceColumns.rows.map((row) => row.column_name));
    }

    await source.transaction(async (snapshot) => {
      await snapshot.query("SET TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY");
      for (const table of ordered) {
        const columns = columnsByTable.get(table)!;
        const pk = await snapshot.query<ColumnRow>(
          `SELECT kcu.column_name
           FROM information_schema.table_constraints tc
           JOIN information_schema.key_column_usage kcu
             ON tc.constraint_name=kcu.constraint_name AND tc.constraint_schema=kcu.constraint_schema
           WHERE tc.constraint_type='PRIMARY KEY' AND tc.table_schema='public' AND tc.table_name=$1
           ORDER BY kcu.ordinal_position`,
          [table],
        );
        const orderBy = pk.rows.length ? pk.rows.map((row) => quoteIdent(row.column_name)).join(",") : "ctid";
        const count = await snapshot.query<CountRow>(`SELECT count(*)::text AS n FROM ${tableRef(table)}`);
        const total = Number(count.rows[0]?.n ?? "0");
        sourceCounts.set(table, total);
        console.log(`Copying ${table}: ${total} rows`);

        for (let offset = 0; offset < total; offset += BATCH_SIZE) {
          const batch = await snapshot.query<Record<string, unknown>>(
            `SELECT * FROM ${tableRef(table)} ORDER BY ${orderBy} LIMIT $1 OFFSET $2`,
            [BATCH_SIZE, offset],
          );
          const client = await target.connect();
          try {
            await copyBatch(client, table, columns, batch.rows);
          } finally {
            client.release();
          }
        }
      }
    });

    const sequences = await target.query<{ table_name: string; column_name: string; sequence_name: string | null }>(
      `SELECT table_name, column_name,
              pg_get_serial_sequence(format('%I.%I', table_schema, table_name), column_name) AS sequence_name
       FROM information_schema.columns
       WHERE table_schema='public' AND column_default LIKE 'nextval(%'`,
    );
    for (const row of sequences.rows) {
      if (!row.sequence_name) continue;
      await target.query(
        `SELECT setval($1::regclass, COALESCE(MAX(${quoteIdent(row.column_name)}), 1), COUNT(*) > 0) FROM ${tableRef(row.table_name)}`,
        [row.sequence_name],
      );
    }

    for (const table of ordered) {
      const actual = await target.query<CountRow>(`SELECT count(*)::text AS n FROM ${tableRef(table)}`);
      const expected = sourceCounts.get(table) ?? 0;
      if (Number(actual.rows[0]?.n ?? "0") !== expected) {
        throw new Error(`Row count verification failed for ${table}. The target is partial; do not point the app at it.`);
      }
    }
    await target.query("INSERT INTO app_schema_migrations(version) VALUES (1)");
    console.log(`Verified ${ordered.length} tables. Neon schema version 1 is marked ready.`);
  } finally {
    await source.close();
    await target.end();
  }
}

main().catch((error: unknown) => {
  console.error("Local-to-Neon migration failed:", error);
  process.exitCode = 1;
});
