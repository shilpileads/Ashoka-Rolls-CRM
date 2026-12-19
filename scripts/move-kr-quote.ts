import { getDb } from "../src/lib/db";
(async () => {
  const db = await getDb();
  await db.query("UPDATE quotes SET enquiry_id=1673 WHERE quote_no LIKE '%M072' AND enquiry_id=813");
  await db.query("UPDATE documents SET enquiry_id=1673 WHERE enquiry_id=813 AND name LIKE 'K.R. Pulp%'");
  await db.query("UPDATE activity SET enquiry_id=1673 WHERE enquiry_id=813 AND action LIKE 'Quotation given to the sales manager%'");
  await db.query("UPDATE enquiries SET with_mgr=false, stage='enquiry' WHERE id=813");
  await db.query("UPDATE enquiries SET with_mgr=true, status='open', stage='quoted', sales_manager_id=COALESCE(sales_manager_id,5) WHERE id=1673");
  console.table((await db.query(`SELECT e.id, e.stage, e.with_mgr, (SELECT string_agg(q.quote_no || ':' || q.status, ',') FROM quotes q WHERE q.enquiry_id=e.id) quotes FROM enquiries e WHERE e.id IN (813,1673)`)).rows);
  process.exit(0);
})();
