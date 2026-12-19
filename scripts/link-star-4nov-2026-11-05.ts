// Links the client's 4 Nov mail "ENQ. for offer for Job Work Bottom Roll 2nd Press PM-1" (Star Paper Mills, purchase10@starpapers.com) to enquiry 1446, where quotation M071 lives,
// so the revised M071 can be sent on that mail's thread and stays ONE enquiry. Undo: set these mails' enquiry_id / client_id / inbox_status back to the values printed.
// @ts-nocheck
import { getDb } from "../src/lib/db";
(async () => {
  const db = await getDb(); const q = async (s, p = []) => (await db.query(s, p)).rows;
  const rows = await q("SELECT gmail_msg_id, enquiry_id, client_id, inbox_status, classification, thread_id, sent_at::text s, left(subject,70) subj FROM emails WHERE subject ILIKE '%Bottom Roll 2nd Press PM-1%' AND sent_at >= '2026-11-03' ORDER BY sent_at");
  console.log("found:", JSON.stringify(rows));
  const enq = (await q("SELECT id, client_id FROM enquiries WHERE id=1446"))[0];
  console.log("target enquiry:", JSON.stringify(enq));
  const threads = [...new Set(rows.map((r) => r.thread_id).filter(Boolean))];
  const all = threads.length ? await q("SELECT gmail_msg_id, enquiry_id, client_id, inbox_status FROM emails WHERE thread_id = ANY($1::text[])", [threads]) : rows;
  console.log("UNDO values:", JSON.stringify(all));
  for (const r of all) await db.query("UPDATE emails SET enquiry_id=$2, client_id=$3, inbox_status='handled' WHERE gmail_msg_id=$1", [r.gmail_msg_id, enq.id, enq.client_id]);
  await db.query("INSERT INTO activity (enquiry_id, action, detail) VALUES ($1,'Client wrote again: mail linked to this enquiry',$2)", [enq.id, "ENQ. for offer for Job Work Bottom Roll 2nd Press PM-1 (4 Nov): same enquiry, quotation M071 to be re-sent"]);
  console.log("linked", all.length, "mail(s) to enquiry", enq.id);
  process.exit(0);
})();
