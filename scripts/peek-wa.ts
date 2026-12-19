import { getDb } from "../src/lib/db";
(async () => {
  const db = await getDb();
  const cos = `(c.name ~* '(star paper|k r pulp|bilt|ballarpur|padmavati|n r agarwal|satl?uj|satluj)')`;
  console.log("== quotes of the companies named in the chat (since 1 Aug)");
  console.table((await db.query(`SELECT left(c.name,22) co, q.quote_no, q.revision rev, q.quote_date::text qdate, q.sent_at::date::text sent, q.sent_via via, q.status, q.handed_at::date::text handed, e.id enq, e.stage
    FROM quotes q JOIN enquiries e ON e.id=q.enquiry_id JOIN clients c ON c.id=e.client_id
    WHERE ${cos} AND COALESCE(q.sent_at::date, q.quote_date) >= '2026-08-01' ORDER BY c.name, q.quote_date, q.revision`)).rows);
  console.log("== outbound mails with a quotation, 20 Sep onwards, for those companies");
  console.table((await db.query(`SELECT to_char(m.sent_at at time zone 'Asia/Kolkata','DD Mon HH24:MI') t, left(c.name,20) co, m.classification cls, left(m.to_addr,30) tto, left(m.subject,55) subj,
      (SELECT string_agg(left(a.filename,38), ' ; ') FROM email_attachments a WHERE a.email_key=m.gmail_msg_id AND a.filename ~* '(quot|offer|ARLLP|M0)') atts
    FROM emails m JOIN clients c ON c.id=m.client_id
    WHERE ${cos} AND m.direction='out' AND m.sent_at >= '2026-09-20' AND m.classification IN ('quotation','revised_quotation') ORDER BY m.sent_at`)).rows);
  console.log("== other outbound quotation mails 22 Sep, 14 Oct (any company)");
  console.table((await db.query(`SELECT to_char(m.sent_at at time zone 'Asia/Kolkata','DD Mon HH24:MI') t, left(COALESCE(c.name,'?'),22) co, left(m.to_addr,28) tto, left(m.subject,50) subj
    FROM emails m LEFT JOIN clients c ON c.id=m.client_id WHERE m.direction='out' AND m.classification IN ('quotation','revised_quotation')
      AND (m.sent_at::date IN ('2026-09-22','2026-10-14')) ORDER BY m.sent_at`)).rows);
  process.exit(0);
})();
