import { getDb } from "../src/lib/db";
(async () => {
  const db = await getDb();
  console.log("== quotes M071 / M072 in the app");
  console.table((await db.query(`SELECT q.quote_no, q.revision rev, q.quote_date::text d, q.status, q.sent_at::date::text sent, q.enquiry_id enq, left(c.name,24) co FROM quotes q JOIN enquiries e ON e.id=q.enquiry_id JOIN clients c ON c.id=e.client_id WHERE q.quote_no ~ 'M07[12]' ORDER BY q.quote_no, q.revision`)).rows);
  console.log("== K R Pulp enquiries");
  console.table((await db.query(`SELECT e.id, e.client_ref, e.enquiry_date::text d, e.enquiry_type typ, e.stage, e.status, e.with_mgr, e.dormant, left(e.subject,50) subj, (SELECT count(*) FROM quotes q WHERE q.enquiry_id=e.id) q, (SELECT count(*) FROM enquiry_rolls r WHERE r.enquiry_id=e.id) rolls, u.name mgr
    FROM enquiries e JOIN clients c ON c.id=e.client_id LEFT JOIN app_users u ON u.id=e.sales_manager_id WHERE c.name ILIKE 'K R Pulp%' AND e.duplicate_of IS NULL ORDER BY e.enquiry_date DESC`)).rows);
  console.log("== mails with K R in the last 30 days");
  console.table((await db.query(`SELECT to_char(m.sent_at at time zone 'Asia/Kolkata','DD Mon HH24:MI') t, m.direction d, m.classification c, m.enquiry_id enq, left(m.subject,60) s FROM emails m JOIN clients c ON c.id=m.client_id WHERE c.name ILIKE 'K R Pulp%' AND m.sent_at > now() - interval '40 days' ORDER BY m.sent_at`)).rows);
  process.exit(0);
})();
