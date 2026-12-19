// Re-reads tax invoices and ledger statements from stored attachments. Web app must be stopped:
//   npx tsx scripts/billing.ts
import { getDb } from "../src/lib/db";
import { processBilling } from "../src/lib/ingest/billing";

async function main() {
  const db = await getDb();
  const r = await processBilling(db, (s) => console.log(s));
  console.log("DONE", JSON.stringify(r));
  const c = await db.query<{ n: number; total: number }>("SELECT count(*)::int AS n, COALESCE(sum(balance_due),0)::float8 AS total FROM receivables");
  console.log("receivables rows:", c.rows[0]);
  process.exit(0);
}
main().catch((e) => { console.error(e); process.exit(1); });
