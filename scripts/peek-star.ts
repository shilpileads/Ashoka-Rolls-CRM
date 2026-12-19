import { getDb } from "../src/lib/db";
(async () => {
  const db = await getDb();
  console.table((await db.query(`SELECT q.quote_no, q.revision rev, q.quote_date::text d, q.status, q.sent_at::text sent, q.subtotal::float8 subtotal, (SELECT string_agg(l.qty || ' x ' || l.unit_price, '; ') FROM quote_lines l WHERE l.quote_id=q.id) lines FROM quotes q WHERE q.quote_no LIKE '%M071%' AND q.enquiry_id=1446`)).rows);
  process.exit(0);
})();
