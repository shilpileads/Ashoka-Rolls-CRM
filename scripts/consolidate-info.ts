// Maps the info@ mail into journeys the same way the marketing mail was mapped: conversation -> enquiry -> quotation -> PO -> proforma -> invoice.
// Only info@ mail is touched. Everything else already in the app is left as it is.
import { getDb } from "../src/lib/db";
import { consolidate } from "../src/lib/ingest/consolidate";

async function snap(db: Awaited<ReturnType<typeof getDb>>) {
  const q = async (sql: string) => (await db.query<{ n: number }>(sql)).rows[0].n;
  return {
    enquiries: await q("SELECT count(*)::int n FROM enquiries WHERE duplicate_of IS NULL"),
    quotes: await q("SELECT count(*)::int n FROM quotes"),
    pos: await q("SELECT count(*)::int n FROM purchase_orders"),
    pis: await q("SELECT count(*)::int n FROM proforma_invoices"),
    invoices: await q("SELECT count(*)::int n FROM invoices"),
    companies: await q("SELECT count(*)::int n FROM clients WHERE NOT hidden"),
    infoMailsLinked: await q("SELECT count(*)::int n FROM emails WHERE mailbox='info' AND enquiry_id IS NOT NULL"),
    infoMailsWaiting: await q("SELECT count(*)::int n FROM emails WHERE inbox_status='history'"),
  };
}
(async () => {
  const db = await getDb();
  const before = await snap(db);
  const r = await consolidate((x) => console.log(`[${x.step}] ${x.detail}`), { mailbox: "info" });
  // mapped mails leave the review list; the ones still unmapped stay there for a person
  await db.query("UPDATE emails SET inbox_status=NULL WHERE inbox_status='history' AND enquiry_id IS NOT NULL");
  const after = await snap(db);
  console.log("created:", JSON.stringify(r));
  console.table({ before, after });
  process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });
