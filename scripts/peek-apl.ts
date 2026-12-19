import { getDb } from "../src/lib/db";
(async () => {
  const db = await getDb();
  console.table((await db.query(`SELECT to_char(m.sent_at at time zone 'Asia/Kolkata','DD Mon HH24:MI') t, m.direction d, m.classification cls, m.inbox_status st, m.enquiry_id enq, left(COALESCE(c.name,'-'),24) co, c.hidden hid, left(m.from_addr,32) frm, left(m.subject,55) subj, m.source_file LIKE 'live-%' live
    FROM emails m LEFT JOIN clients c ON c.id=m.client_id
    WHERE m.sent_at > now() - interval '12 days' AND (m.from_addr ~* 'apollo|aplapollo' OR m.subject ~* 'apollo' OR m.to_addr ~* 'apollo') ORDER BY m.sent_at`)).rows);
  console.table((await db.query(`SELECT id, name, in_tally, hidden, not_a_company FROM clients WHERE name ~* 'apollo|\mapl\M' ORDER BY name`)).rows);
  process.exit(0);
})();
