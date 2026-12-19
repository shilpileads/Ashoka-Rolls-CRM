// @ts-nocheck
import { getDb } from "../src/lib/db";
(async () => {
  const db = await getDb(); const q = async (s, p = []) => (await db.query(s, p)).rows;
  console.log("PO", await q("SELECT id,po_no,po_date::text d,value,order_type,pdf_url,quote_id,so_no,notes FROM purchase_orders WHERE id=1618"));
  console.log("ENQ", await q("SELECT id,ref,enquiry_date::text d,enquiry_type,left(subject,70) s,stage,status FROM enquiries WHERE id=579"));
  console.log("MAIL", await q("SELECT left(subject,60) s, sent_at::text t FROM emails WHERE gmail_msg_id LIKE 'mid:6aeb287d%'"));
  console.log("ATT", await q("SELECT filename, kind, left(saved_path,80) p FROM email_attachments WHERE email_key LIKE 'mid:6aeb287d%'"));
  console.log("QUOTES on enq", await q("SELECT quote_no, status, subtotal FROM quotes WHERE enquiry_id=579 AND NOT is_test ORDER BY id DESC LIMIT 3"));
  process.exit(0);
})();
