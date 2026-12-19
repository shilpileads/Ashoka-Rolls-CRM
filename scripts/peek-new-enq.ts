import { getDb } from "../src/lib/db";
(async () => {
  const db = await getDb();
  console.table((await db.query(`SELECT e.id, e.client_ref, e.enquiry_date::text d, e.enquiry_type typ, e.stage, left(e.subject,40) subj,
     (SELECT count(*) FROM documents x WHERE x.enquiry_id=e.id) docs, (SELECT count(*) FROM emails m WHERE m.enquiry_id=e.id) mails,
     (SELECT count(*) FROM enquiry_rolls r WHERE r.enquiry_id=e.id) rolls
     FROM enquiries e WHERE e.client_id=544 AND e.duplicate_of IS NULL ORDER BY e.id DESC LIMIT 4`)).rows);
  console.table((await db.query(`SELECT d.id, d.enquiry_id, d.name, d.gmail_msg_id IS NOT NULL has_msg FROM documents d WHERE d.name ILIKE '%401-03-SP00%'`)).rows);
  console.table((await db.query(`SELECT m.gmail_msg_id IS NOT NULL ok, m.enquiry_id, m.thread_id, left(m.subject,40) s, m.sent_at::text FROM emails m WHERE m.subject ILIKE '%INQ#10918803%' ORDER BY sent_at`)).rows);
  console.table((await db.query(`SELECT column_name FROM information_schema.columns WHERE table_name='enquiry_rolls' ORDER BY ordinal_position`)).rows);
  console.table((await db.query(`SELECT count(*) n FROM information_schema.tables WHERE table_name='rate_card' OR table_name='rate_cards'`)).rows);
  process.exit(0);
})();
