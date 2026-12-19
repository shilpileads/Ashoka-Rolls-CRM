import { getDb } from "../src/lib/db";
(async () => {
  const db = await getDb();
  console.table((await db.query(`SELECT m.gmail_msg_id k, to_char(m.sent_at at time zone 'Asia/Kolkata','DD Mon HH24:MI') t, m.client_id, left(c.name,22) co, m.enquiry_id enq, m.matched_by, left(m.to_addr,28) tto FROM emails m LEFT JOIN clients c ON c.id=m.client_id WHERE m.subject ILIKE '%SPL/ENQ/2026-27/0318%' ORDER BY m.sent_at`)).rows.map((r: any) => ({ ...r, k: String(r.k).slice(0, 18) })));
  console.table((await db.query(`SELECT a.filename, left(a.kind,8) kind FROM email_attachments a JOIN emails m ON m.gmail_msg_id=a.email_key WHERE m.subject ILIKE 'Re: Enquiry: SPL/ENQ/2026-27/0318%' AND m.direction='out'`)).rows);
  console.table((await db.query(`SELECT q.id, q.quote_no, q.revision rev, q.quote_date::text d, q.status, q.enquiry_id enq, left(c.name,22) co, q.subtotal::float8 sub FROM quotes q JOIN enquiries e ON e.id=q.enquiry_id JOIN clients c ON c.id=e.client_id WHERE q.quote_date >= '2026-10-14' ORDER BY q.id DESC LIMIT 6`)).rows);
  console.table((await db.query(`SELECT e.id, e.client_ref, e.stage, e.with_mgr FROM enquiries e WHERE e.id=2311`)).rows);
  process.exit(0);
})();
