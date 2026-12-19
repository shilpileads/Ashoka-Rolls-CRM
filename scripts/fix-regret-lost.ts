// Enquiries that were auto-marked lost from a mail's wording are re-read with the stricter rules.
// "no-regret rate" is a price request, not a regret. Those are reopened (as proforma / quoted / enquiry) and the mail is flagged for a person.
import { getDb } from "../src/lib/db";
import { isRealRegret, isRevisionRequest } from "../src/lib/ingest/classify";
(async () => {
  const db = await getDb();
  const rows = (await db.query<{ id: number; ref: string; mid: string; body: string | null; sent: string }>(
    `SELECT e.id, COALESCE(e.ref,e.enquiry_no) AS ref, m.gmail_msg_id AS mid, m.body_text AS body, m.sent_at::text AS sent
     FROM enquiries e JOIN emails m ON m.enquiry_id=e.id AND m.classification='regret' AND m.direction='in'
     WHERE e.status='lost' AND e.lost_reason LIKE 'Regret per email%'`)).rows;
  let fixed = 0;
  for (const r of rows) {
    const b = (r.body ?? "").slice(0, 1500);
    if (isRealRegret(b)) continue;
    const rev = isRevisionRequest(b);
    await db.query(
      `UPDATE enquiries SET status='open', lost_reason=NULL,
         stage = CASE WHEN EXISTS (SELECT 1 FROM proforma_invoices p WHERE p.enquiry_id=$1) THEN 'pi'
                      WHEN EXISTS (SELECT 1 FROM quotes q WHERE q.enquiry_id=$1) THEN 'quoted' ELSE 'enquiry' END WHERE id=$1`, [r.id]);
    await db.query("UPDATE emails SET classification=$2, inbox_status=CASE WHEN $3 AND sent_at > now() - interval '45 days' THEN 'reply' ELSE inbox_status END WHERE gmail_msg_id=$1",
      [r.mid, rev ? "revision_request" : "followup", rev]);
    fixed++;
    console.log("reopened", r.ref, r.sent.slice(0, 10), rev ? "(asks for better price)" : "");
  }
  // recent inbound replies on existing enquiries that ask for a better price and have not been looked at
  const cand = (await db.query<{ gmail_msg_id: string; body_text: string | null }>(
    `SELECT gmail_msg_id, body_text FROM emails
     WHERE direction='in' AND enquiry_id IS NOT NULL AND sent_at > now() - interval '30 days' AND inbox_status IS NULL
       AND classification IN ('followup','other')`)).rows;
  let more = 0;
  for (const c of cand) {
    if (!isRevisionRequest((c.body_text ?? "").slice(0, 1500))) continue;
    await db.query("UPDATE emails SET classification='revision_request', inbox_status='reply' WHERE gmail_msg_id=$1", [c.gmail_msg_id]);
    more++;
  }
  console.log(`reopened ${fixed} of ${rows.length} auto-lost enquiries; ${more} recent replies flagged`);
  process.exit(0);
})();
