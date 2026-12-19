// @ts-nocheck
import { getDb } from "../src/lib/db";
(async () => {
  const db = await getDb(); const q = async (s, p = []) => (await db.query(s, p)).rows;
  console.log(await q("SELECT gmail_msg_id,thread_id,direction,mailbox,sent_at::text s,left(to_addr,80) t,left(subject,90) sub,enquiry_id,client_id,classification FROM emails WHERE sent_at > '2026-11-04 08:00+05' ORDER BY sent_at DESC LIMIT 6"));
  console.log(await q("SELECT id,quote_no,enquiry_id,status,sent_at::text s,sent_to,sent_message_id FROM quotes WHERE quote_no ILIKE '%M079' ORDER BY id DESC"));
  console.log(await q("SELECT id,enquiry_id,name FROM documents WHERE name ILIKE '%M079%'"));
  process.exit(0);
})();
