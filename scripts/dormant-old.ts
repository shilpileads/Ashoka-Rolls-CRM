// Open enquiries older than 90 days that never got a quotation (or any order) are history, not live work: park them as Dormant.
import fs from "node:fs";
import path from "node:path";
import { getDb } from "../src/lib/db";
(async () => {
  const db = await getDb();
  const before = (await db.query<{ n: number }>("SELECT count(*)::int n FROM enquiries WHERE duplicate_of IS NULL AND status='open' AND stage='enquiry' AND NOT dormant")).rows[0].n;
  const r = await db.query<{ id: number }>(
    `UPDATE enquiries e SET dormant=true
     WHERE e.duplicate_of IS NULL AND e.status='open' AND e.stage='enquiry' AND NOT e.dormant AND NOT e.with_mgr
       AND e.enquiry_date < current_date - 90
       AND NOT EXISTS (SELECT 1 FROM quotes q WHERE q.enquiry_id=e.id)
       AND NOT EXISTS (SELECT 1 FROM purchase_orders x WHERE x.enquiry_id=e.id)
       AND NOT EXISTS (SELECT 1 FROM proforma_invoices x WHERE x.enquiry_id=e.id)
       AND NOT EXISTS (SELECT 1 FROM invoices x WHERE x.enquiry_id=e.id)
       AND NOT EXISTS (SELECT 1 FROM payments x WHERE x.enquiry_id=e.id)
     RETURNING e.id`);
  const ids = r.rows.map((x) => x.id);
  if (ids.length) await db.query("INSERT INTO activity (enquiry_id, action, detail) SELECT x, 'Marked dormant', 'Older than 90 days with no quotation' FROM unnest($1::int[]) AS x", [ids]);
  const f = path.resolve(process.cwd(), "..", "data", "dormant-undo-2026-10-18.json");
  fs.writeFileSync(f, JSON.stringify(ids));
  console.log(`open enquiries with no quotation, before: ${before}; marked dormant: ${ids.length}; undo list: ${f}`);
  console.table((await db.query(`SELECT to_char(enquiry_date,'YYYY') y, count(*)::int n FROM enquiries WHERE dormant AND duplicate_of IS NULL GROUP BY 1 ORDER BY 1 DESC`)).rows);
  process.exit(0);
})();
