// Read-only: everything of Krishnanchal (client 373): enquiries, quotations, POs, invoices, challans.
// @ts-nocheck
import { getDb } from "../src/lib/db";
(async () => {
  const db = await getDb(); const q = async (s, p = []) => (await db.query(s, p)).rows;
  const t = (rows) => rows.map((r) => Object.values(r).map((v) => (v == null ? "-" : String(v).slice(0, 38))).join(" | ")).join("\n");
  console.log("ENQUIRIES id | date | type | source | stage | status | subject\n" + t(await q("SELECT id, enquiry_date::text, enquiry_type, left(source,18), stage, status, left(COALESCE(subject,''),40) FROM enquiries WHERE client_id=373 ORDER BY enquiry_date, id")));
  console.log("\nQUOTES id | no | rev | date | status | subtotal | enq\n" + t(await q("SELECT q.id, right(q.quote_no,18), q.revision, q.quote_date::text, q.status, q.subtotal, q.enquiry_id FROM quotes q JOIN enquiries e ON e.id=q.enquiry_id WHERE e.client_id=373 AND NOT q.is_test ORDER BY q.quote_date")));
  console.log("\nPOS id | po_no | date | value | enq | quote | pdf?\n" + t(await q("SELECT po.id, left(po.po_no,36), po.po_date::text, po.value, po.enquiry_id, po.quote_id, (po.pdf_url IS NOT NULL) FROM purchase_orders po JOIN enquiries e ON e.id=po.enquiry_id WHERE e.client_id=373 ORDER BY po.po_date NULLS FIRST, po.id")));
  console.log("\nINVOICES id | no | date | amount | enq | po_ref | po_date\n" + t(await q("SELECT i.id, i.invoice_no, i.invoice_date::text, i.amount, i.enquiry_id, i.po_ref, i.po_date::text FROM invoices i JOIN enquiries e ON e.id=i.enquiry_id WHERE e.client_id=373 ORDER BY i.invoice_date")));
  console.log("\nCHALLANS(jobcards) id | challan | date | po_ref | enq\n" + t(await q("SELECT id, challan_in_no, challan_in_date::text, po_ref, enquiry_id FROM jobcards WHERE client_id=373 ORDER BY challan_in_date")));
  process.exit(0);
})();
