// Read-only
// @ts-nocheck
import { getDb } from "../src/lib/db";
(async () => {
  const db = await getDb(); const q = async (s, p = []) => (await db.query(s, p)).rows;
  const t = (rows) => rows.map((r) => Object.values(r).map((v) => (v == null ? "-" : String(v).slice(0, 60))).join(" | ")).join("\n");
  console.log("PO pdf files:\n" + t(await q("SELECT po.id, po.po_no, po.po_date::text, regexp_replace(COALESCE(po.pdf_url,''),'^.*[\\/]','') f, po.enquiry_id FROM purchase_orders po JOIN enquiries e ON e.id=po.enquiry_id WHERE e.client_id=373 AND po.po_date >= '2025-04-01' ORDER BY po.po_date, po.id")));
  console.log("\njobcards cols:", (await q("SELECT column_name FROM information_schema.columns WHERE table_name='jobcards'")).map((r) => r.column_name).join(","));
  console.log("\ninvoice docs/dispatch:", t(await q("SELECT i.id, i.invoice_no, i.invoice_date::text, i.amount, i.challan_ref, i.dispatch_id FROM invoices i JOIN enquiries e ON e.id=i.enquiry_id WHERE e.client_id=373 AND i.invoice_date>='2026-01-01' ORDER BY i.invoice_date")));
  console.log("\nactivity/mails per PO enquiries: PO mails", t(await q("SELECT m.sent_at::date::text, left(m.subject,40), left(m.from_addr,32), m.enquiry_id FROM emails m WHERE m.client_id=373 AND m.classification='po' AND m.sent_at>='2026-04-01' ORDER BY m.sent_at")));
  process.exit(0);
})();
