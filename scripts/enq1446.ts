// READ-ONLY
// @ts-nocheck
import { getDb } from "../src/lib/db";
(async () => {
  const db = await getDb(); const q = async (s, p = []) => (await db.query(s, p)).rows;
  console.log("enquiry:", JSON.stringify(await q("SELECT id, enquiry_date::text d, status, stage, sales_manager_id FROM enquiries WHERE id=1446")));
  console.log("quotes:", JSON.stringify(await q("SELECT id, right(quote_no,6) n, revision, quote_date::text qd, status, sent_at::text s, emailed_at::text em, is_test FROM quotes WHERE enquiry_id=1446 ORDER BY revision, id")));
  console.log("POs:", JSON.stringify(await q("SELECT po_no, po_date::text d FROM purchase_orders WHERE enquiry_id=1446")));
  console.log("PIs:", JSON.stringify(await q("SELECT pi_no, pi_date::text d FROM proforma_invoices WHERE enquiry_id=1446")));
  console.log("invoices:", JSON.stringify(await q("SELECT invoice_no, invoice_date::text d, amount FROM invoices WHERE enquiry_id=1446")));
  console.log("payments:", JSON.stringify(await q("SELECT paid_on::text d, amount FROM payments WHERE enquiry_id=1446")));
  console.log("Star managers:", JSON.stringify(await q("SELECT u.name, count(*)::int n FROM enquiries e JOIN app_users u ON u.id=e.sales_manager_id WHERE e.client_id=1373 GROUP BY 1 ORDER BY 2 DESC")));
  process.exit(0);
})();
