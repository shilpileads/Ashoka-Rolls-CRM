import { getDb } from "../src/lib/db";
(async () => {
  const db = await getDb();
  const r = await db.query<any>(`
   SELECT c.id, c.name,
     (SELECT count(*)::int FROM enquiries e WHERE e.client_id=c.id) enq,
     (SELECT count(*)::int FROM enquiries e WHERE e.client_id=c.id AND e.legacy_ref IS NOT NULL) from_master,
     (SELECT count(*)::int FROM quotes q JOIN enquiries e ON e.id=q.enquiry_id WHERE e.client_id=c.id) quotes,
     (SELECT count(*)::int FROM purchase_orders p JOIN enquiries e ON e.id=p.enquiry_id WHERE e.client_id=c.id) pos,
     (SELECT count(*)::int FROM proforma_invoices p JOIN enquiries e ON e.id=p.enquiry_id WHERE e.client_id=c.id) pis,
     (SELECT count(*)::int FROM invoices p JOIN enquiries e ON e.id=p.enquiry_id WHERE e.client_id=c.id) invs,
     (SELECT string_agg(DISTINCT classification, ',') FROM emails m WHERE m.client_id=c.id) cls,
     (SELECT count(*)::int FROM emails m WHERE m.client_id=c.id) mails,
     (SELECT string_agg(DISTINCT e.stage||'/'||e.status, ',') FROM enquiries e WHERE e.client_id=c.id) st
   FROM clients c WHERE c.not_a_company AND NOT c.in_tally ORDER BY c.name`);
  for (const x of r.rows) console.log([x.id, x.name.slice(0,45), `enq${x.enq}`, `master${x.from_master}`, `q${x.quotes}`, `po${x.pos}`, `pi${x.pis}`, `inv${x.invs}`, `mail${x.mails}`, x.cls, x.st].join(" | "));
  process.exit(0);
})();
