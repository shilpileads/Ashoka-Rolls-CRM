// READ-ONLY: enquiries that were made from a PO / quotation / invoice mail, with NO enquiry mail anywhere on them: the "enquiry received" date is really the date of that later document. Stop the app first.
// @ts-nocheck
import { getDb } from "../src/lib/db";
(async () => {
  const db = await getDb();
  const where = `COALESCE(e.no_enquiry_on_file,false) = false AND e.duplicate_of IS NULL AND COALESCE(e.source,'') ILIKE 'Email%'
    AND NOT EXISTS (SELECT 1 FROM emails m WHERE m.enquiry_id=e.id AND m.direction='in' AND lower(m.classification)='enquiry')
    AND (EXISTS (SELECT 1 FROM purchase_orders p WHERE p.enquiry_id=e.id) OR EXISTS (SELECT 1 FROM proforma_invoices pi WHERE pi.enquiry_id=e.id) OR EXISTS (SELECT 1 FROM quotes q WHERE q.enquiry_id=e.id AND NOT q.is_test))`;
  const n = (await db.query(`SELECT count(*)::int n FROM enquiries e WHERE ${where}`)).rows[0].n;
  console.log("enquiries with a PO / PI / quotation but no enquiry mail on them:", n);
  const rows = (await db.query(`SELECT e.id, e.enquiry_no, e.enquiry_date::text d, e.legacy_ref, c.name, (SELECT min(po_date)::text FROM purchase_orders WHERE enquiry_id=e.id) po, (SELECT min(quote_date)::text FROM quotes WHERE enquiry_id=e.id AND NOT is_test) q FROM enquiries e LEFT JOIN clients c ON c.id=e.client_id WHERE ${where} ORDER BY e.enquiry_date DESC LIMIT 12`)).rows;
  for (const r of rows) console.log(" ", String(r.name).slice(0, 34).padEnd(34), "| enquiry date", r.d, "| PO", r.po ?? "-", "| quote", r.q ?? "-", "|", r.enquiry_no);
  const kr = (await db.query(`SELECT e.id, e.enquiry_no, e.enquiry_date::text d, e.source, COALESCE(e.no_enquiry_on_file,false) noenq, e.legacy_ref FROM enquiries e WHERE e.id=6041`)).rows[0];
  console.log("Krishnanchal 6041:", JSON.stringify(kr));
  process.exit(0);
})();
