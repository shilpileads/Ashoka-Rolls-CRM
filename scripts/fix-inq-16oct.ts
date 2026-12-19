import { getDb } from "../src/lib/db";
import { refKeys } from "../src/lib/clientRef";
(async () => {
  const db = await getDb();
  const rows = (await db.query<{ gmail_msg_id: string; subject: string; sent: string; enquiry_id: number | null }>(
    `SELECT gmail_msg_id, subject, sent_at::text sent, enquiry_id FROM emails WHERE subject ILIKE '%INQ#10918803%' ORDER BY sent_at`)).rows;
  for (const [i, r] of rows.entries()) {
    const isReply = /^\s*re\s*:/i.test(r.subject);
    if (!isReply) await db.query("UPDATE emails SET enquiry_id=NULL, classification='enquiry', inbox_status='new' WHERE gmail_msg_id=$1", [r.gmail_msg_id]);
    else await db.query("UPDATE emails SET enquiry_id=NULL WHERE gmail_msg_id=$1", [r.gmail_msg_id]);
    console.log(isReply ? "unlinked reply  " : "now a new enquiry", r.sent.slice(0, 16), r.subject.slice(0, 60), "(was enquiry", r.enquiry_id + ")");
  }
  // other recent client mails whose request number does not belong to the enquiry they are filed under (information only)
  const sus = (await db.query<{ subject: string; sent: string; co: string; ref: string | null }>(
    `SELECT m.subject, m.sent_at::date::text sent, c.name co, e.client_ref ref FROM emails m JOIN enquiries e ON e.id=m.enquiry_id JOIN clients c ON c.id=e.client_id
     WHERE m.direction='in' AND m.sent_at > now() - interval '60 days'`)).rows
    .filter((r) => { const k = refKeys(r.subject); return k.length > 0 && !k.some((x) => (r.ref ?? "").toLowerCase().includes(x)); });
  console.log("recent client mails filed under an enquiry with a different request number:", sus.length);
  for (const s of sus.slice(0, 12)) console.log(" -", s.sent, s.co.slice(0, 30), "|", s.subject.slice(0, 55), "| filed under:", s.ref ?? "(no ref)");
  process.exit(0);
})();
