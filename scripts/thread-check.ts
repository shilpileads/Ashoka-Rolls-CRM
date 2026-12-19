// READ-ONLY: which enquiry each mail of the Star "ENQ. for offer ... Bottom Roll 2nd Press PM-1" thread is on, and the facts of those enquiries.
// @ts-nocheck
import { getDb } from "../src/lib/db";
(async () => {
  const db = await getDb(); const q = async (s, p = []) => (await db.query(s, p)).rows;
  console.log("mails:", JSON.stringify(await q("SELECT sent_at::text s, direction, enquiry_id, client_id, classification FROM emails WHERE subject ILIKE '%Bottom Roll 2nd Press PM-1%' ORDER BY sent_at")));
  for (const id of [1063, 1446]) {
    console.log("enq", id, JSON.stringify(await q("SELECT e.id, e.enquiry_date::text d, e.status, (SELECT max(invoice_date)::text FROM invoices i WHERE i.enquiry_id=e.id) inv, (SELECT max(paid_on)::text FROM payments y WHERE y.enquiry_id=e.id) pay, (SELECT max(po_date)::text FROM purchase_orders p WHERE p.enquiry_id=e.id) po FROM enquiries e WHERE e.id=$1", [id])));
  }
  process.exit(0);
})();
