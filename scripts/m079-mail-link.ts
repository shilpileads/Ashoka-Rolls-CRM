// Sets the M079 quotation's sent time/recipient/message id from the real mail (sent 04.11.2026 12:18 from marketing@). Undo: previous sent_at was the time of marking (now()), sent_to null.
// @ts-nocheck
import { getDb } from "../src/lib/db";
(async () => {
  const db = await getDb(); const q = async (s, p = []) => (await db.query(s, p)).rows;
  const m = (await q("SELECT gmail_msg_id,message_id,sent_at::text s,to_addr FROM emails WHERE enquiry_id=5941 AND direction='out' ORDER BY sent_at DESC LIMIT 1"))[0];
  if (!m) { console.log("no mail"); process.exit(1); }
  await db.query("UPDATE quotes SET sent_at=$1::timestamptz, emailed_at=$1::timestamptz, sent_to=$2, sent_via='email', sent_message_id=$3 WHERE quote_no='ARLLP/SSPMPL/2026-27/M079'", [m.s, m.to_addr, m.message_id || m.gmail_msg_id]);
  await db.query("UPDATE emails SET inbox_status='handled' WHERE gmail_msg_id=$1", [m.gmail_msg_id]);
  await db.query("INSERT INTO activity (enquiry_id, action, detail) VALUES (5941,'Quotation mailed to the client',$1)", ["M079 mailed from marketing@ to " + m.to_addr + " on " + m.s.slice(0, 16)]);
  console.log(await q("SELECT quote_no,status,sent_at::text s,sent_to FROM quotes WHERE quote_no ILIKE '%SSPMPL%M079'"));
  process.exit(0);
})();
