import { getDb } from "../src/lib/db";
(async () => {
  const db = await getDb();
  const q = async (t: string, sql: string) => { console.log("\n== " + t); console.table((await db.query(sql)).rows); };
  await q("N R Agarwal enquiries", `SELECT e.id, e.ref, e.enquiry_type typ, e.enquiry_date::text d, e.stage, e.duplicate_of dup, left(e.subject,60) subj,
       (SELECT string_agg(q.quote_no || ' ' || q.quote_date::text, ', ') FROM quotes q WHERE q.enquiry_id=e.id) quotes,
       (SELECT string_agg(r.roll_type || ' ' || COALESCE(r.dia::text,'') || 'x' || COALESCE(r.fl::text,''), '; ') FROM enquiry_rolls r WHERE r.enquiry_id=e.id) rolls
     FROM enquiries e JOIN clients c ON c.id=e.client_id WHERE c.name ILIKE 'N R Agarwal%' ORDER BY e.enquiry_date, e.id`);
  await q("N R Agarwal mails Aug-Oct", `SELECT m.sent_at::date::text d, m.direction dir, m.classification cls, m.enquiry_id enq, left(m.subject,75) subject, left(m.from_addr,28) frm
     FROM emails m JOIN clients c ON c.id=m.client_id WHERE c.name ILIKE 'N R Agarwal%' AND m.sent_at > '2026-08-01' ORDER BY m.sent_at`);
  process.exit(0);
})();
