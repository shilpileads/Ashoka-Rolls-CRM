import { getDb } from "../src/lib/db";
(async () => {
  const db = await getDb();
  console.table((await db.query(`SELECT to_char(sent_at at time zone 'Asia/Kolkata','DD Mon HH24:MI') t, direction d, classification cls, inbox_status st, left(from_addr,30) frm, left(to_addr,28) tto, left(subject,60) subject, enquiry_id enq, (client_id IS NOT NULL) cl
     FROM emails WHERE sent_at >= '2026-10-15 18:30+00' AND sent_at < '2026-10-17 18:30+00' AND direction <> 'out' AND classification NOT IN ('vendor','payment','bill_request') ORDER BY sent_at`)).rows);
  console.table((await db.query(`SELECT count(*) n, max(sent_at at time zone 'Asia/Kolkata')::text newest FROM emails WHERE source_file LIKE 'live-%'`)).rows);
  process.exit(0);
})();
