import { getDb } from "../src/lib/db";
(async () => {
  const db = await getDb();
  console.table((await db.query(`SELECT e.id, e.status, e.stage, e.dormant, e.with_mgr, e.duplicate_of dup,
     (SELECT count(*) FROM purchase_orders x WHERE x.enquiry_id=e.id) po, (SELECT count(*) FROM proforma_invoices x WHERE x.enquiry_id=e.id) pi,
     (SELECT count(*) FROM invoices x WHERE x.enquiry_id=e.id) inv, (SELECT count(*) FROM payments x WHERE x.enquiry_id=e.id) pay,
     (SELECT string_agg(q.quote_no || ':' || q.status, ',') FROM quotes q WHERE q.enquiry_id=e.id) quotes FROM enquiries e WHERE e.id=813`)).rows);
  process.exit(0);
})();
