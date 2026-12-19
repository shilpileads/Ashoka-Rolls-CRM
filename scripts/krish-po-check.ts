// Read-only: has a PO from Krishnanchal been added?
// @ts-nocheck
import { getDb } from "../src/lib/db";
(async () => {
  const db = await getDb(); const q = async (s, p = []) => (await db.query(s, p)).rows;
  console.log("CLIENTS", await q("SELECT id,name,in_tally,hidden FROM clients WHERE name ILIKE '%krishnanchal%' OR name ILIKE '%krishnanchal%'"));
  console.log("POs (latest 8 overall)", await q("SELECT po.id, po.po_no, po.po_date::text d, po.value, po.received_via, c.name, po.enquiry_id, po.created_at::text cr FROM purchase_orders po JOIN enquiries e ON e.id=po.enquiry_id JOIN clients c ON c.id=e.client_id ORDER BY po.id DESC LIMIT 8"));
  console.log("POs of Krishnanchal", await q("SELECT po.id, po.po_no, po.po_date::text d, po.value, c.name, po.enquiry_id FROM purchase_orders po JOIN enquiries e ON e.id=po.enquiry_id JOIN clients c ON c.id=e.client_id WHERE c.name ILIKE '%krishnanchal%' ORDER BY po.id DESC LIMIT 10"));
  console.log("MAILS (last 5 days, krishnanchal or PO-ish)", await q("SELECT gmail_msg_id, direction, mailbox, sent_at::text s, left(from_addr,50) f, left(subject,80) sub, classification, enquiry_id, client_id FROM emails WHERE sent_at > now() - interval '5 days' AND (lower(from_addr||' '||to_addr||' '||subject) ~ 'krishnanchal|kpp' OR classification='po') ORDER BY sent_at DESC LIMIT 15"));
  console.log("ATTACHMENTS", await q("SELECT a.filename, a.kind, e.sent_at::text s, left(e.subject,60) sub, e.client_id FROM email_attachments a JOIN emails e ON e.gmail_msg_id=a.email_key WHERE e.sent_at > now() - interval '5 days' AND lower(e.from_addr||' '||e.subject||' '||a.filename) ~ 'krishnanchal|purchase|po[ _-]' ORDER BY e.sent_at DESC LIMIT 10"));
  process.exit(0);
})();
