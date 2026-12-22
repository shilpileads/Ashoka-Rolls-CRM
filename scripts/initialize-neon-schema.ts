import { PGlite } from "@electric-sql/pglite";
import { Pool, type PoolClient, type QueryResultRow } from "pg";
import type { DbConnection } from "../src/lib/db";
import { SCHEMA } from "../src/lib/schema";
import { migrate, seedIfEmpty } from "../src/lib/seed";

interface TableRow { table_name: string }
interface ColumnRow { column_name: string; udt_name: string; is_nullable: string }

const EMPTY_BUSINESS_TABLES = [
  "clients", "enquiries", "enquiry_rolls", "quotes", "quote_lines",
  "purchase_orders", "proforma_invoices", "invoices", "payments",
  "documents", "emails", "email_attachments", "jobcards", "jobcard_rollers",
  "jw_dispatches", "jw_dispatch_lines", "enquiry_costings", "costing_versions",
  "costing_version_history", "client_industry_ai", "mail_action_done",
  "mail_ai_read", "mail_block", "mail_guess_unlinked", "mail_label_state2",
];

function dbConnection(client: PoolClient): DbConnection {
  return {
    async query<T = Record<string, unknown>>(sql: string, params: unknown[] = []) {
      const result = await client.query<T & QueryResultRow>(sql, params);
      return { rows: result.rows, affectedRows: result.rowCount ?? 0, rowCount: result.rowCount };
    },
  };
}

async function main() {
  if (!process.argv.includes("--confirm-empty-target")) {
    throw new Error("Refusing to run without --confirm-empty-target. Verify that DATABASE_URL points to a new, empty Neon database.");
  }
  if (process.env.ASHOKA_DB_TARGET !== "neon") {
    throw new Error("Set ASHOKA_DB_TARGET=neon before initializing the hosted schema.");
  }
  const connectionString = process.env.DATABASE_URL;
  if (!connectionString) throw new Error("DATABASE_URL is required.");

  const expectedSchema = new PGlite();
  const target = new Pool({
    connectionString,
    max: 1,
    connectionTimeoutMillis: 10000,
    application_name: "ashoka-neon-blank-schema-init",
  });

  try {
    await expectedSchema.waitReady;
    await expectedSchema.exec(SCHEMA);
    const expectedTables = await expectedSchema.query<TableRow>(
      "SELECT table_name FROM information_schema.tables WHERE table_schema='public' AND table_type='BASE TABLE' ORDER BY table_name",
    );
    const tables = expectedTables.rows.map((row) => row.table_name);

    const client = await target.connect();
    try {
      const existing = await client.query<{ tablename: string }>(
        "SELECT tablename FROM pg_tables WHERE schemaname='public' ORDER BY tablename",
      );
      if (existing.rows.length) {
        throw new Error(`Target database is not empty (found ${existing.rows.length} public tables). No changes were made.`);
      }

      await client.query("BEGIN");
      try {
        await client.query("SET LOCAL statement_timeout = '60000ms'");
        await client.query("SET LOCAL lock_timeout = '10000ms'");
        await client.query(SCHEMA);
        const targetTables = await client.query<TableRow>(
          "SELECT table_name FROM information_schema.tables WHERE table_schema='public' AND table_type='BASE TABLE' ORDER BY table_name",
        );
        const targetNames = targetTables.rows.map((row) => row.table_name);
        if (JSON.stringify(tables) !== JSON.stringify(targetNames)) {
          throw new Error(`Source and target table lists differ. Source: ${tables.join(", ")}. Target: ${targetNames.join(", ")}.`);
        }

        const columnMismatches: string[] = [];
        for (const table of tables) {
          const expectedColumns = await expectedSchema.query<ColumnRow>(
            "SELECT column_name, udt_name, is_nullable FROM information_schema.columns WHERE table_schema='public' AND table_name=$1 ORDER BY ordinal_position",
            [table],
          );
          const targetColumns = await client.query<ColumnRow>(
            "SELECT column_name, udt_name, is_nullable FROM information_schema.columns WHERE table_schema='public' AND table_name=$1 ORDER BY ordinal_position",
            [table],
          );
          if (JSON.stringify(expectedColumns.rows) !== JSON.stringify(targetColumns.rows)) {
            columnMismatches.push(`${table}: expected=${JSON.stringify(expectedColumns.rows)} target=${JSON.stringify(targetColumns.rows)}`);
          }
        }
        if (columnMismatches.length) {
          throw new Error(`Column schema mismatches: ${columnMismatches.join("; ")}`);
        }

        await seedIfEmpty(dbConnection(client));
        await migrate(dbConnection(client));

        const populated = [];
        for (const table of EMPTY_BUSINESS_TABLES) {
          const result = await client.query<{ present: boolean }>(
            `SELECT EXISTS (SELECT 1 FROM public."${table}" LIMIT 1) AS present`,
          );
          if (result.rows[0]?.present) populated.push(table);
        }
        if (populated.length) {
          throw new Error(`Expected blank business tables, but found rows in: ${populated.join(", ")}.`);
        }

        await client.query("INSERT INTO app_schema_migrations(version) VALUES (1)");
        await client.query("COMMIT");
        console.log(`Initialized Neon schema version 1: verified ${tables.length} tables and matching columns.`);
        console.log("No local business records or attachments were copied; standard baseline rows were added.");
      } catch (error) {
        try {
          await client.query("ROLLBACK");
        } catch (rollbackError) {
          console.error("Could not roll back failed schema initialization", rollbackError);
        }
        throw error;
      }
    } finally {
      client.release();
    }
  } finally {
    await expectedSchema.close();
    await target.end();
  }
}

main().catch((error: unknown) => {
  console.error("Blank Neon schema initialization failed:", error);
  process.exitCode = 1;
});
