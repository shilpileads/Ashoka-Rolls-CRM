import { getDb } from "../src/lib/db";
(async () => {
  const db = await getDb();
  const q = async (t: string, sql: string, p: unknown[] = []) => { console.log("\n== " + t); console.table((await db.query(sql, p)).rows); };
  await q("mails about this couch roll enquiry",
    `SELECT m.gmail_msg_id, m.mailbox, m.direction, m.classification, m.from_addr, left(m.to_addr,60) AS to_addr, m.sent_at::text, m.enquiry_id, m.client_id, m.inbox_status, left(m.subject,70) AS subject, source_file
     FROM emails m WHERE m.subject ILIKE '%10917289%' OR m.body_text ILIKE '%10917289%' OR m.from_addr ILIKE '%goutam%' ORDER BY m.sent_at`);
  await q("their enquiries",
    `SELECT e.id, e.ref, e.stage, e.status, e.dormant, e.enquiry_date::text, c.name, c.in_tally,
            (SELECT count(*) FROM quotes q WHERE q.enquiry_id=e.id) AS quotes,
            (SELECT count(*) FROM proforma_invoices p WHERE p.enquiry_id=e.id) AS pis,
            (SELECT count(*) FROM invoices i WHERE i.enquiry_id=e.id) AS invs
     FROM enquiries e JOIN clients c ON c.id=e.client_id
     WHERE e.id IN (SELECT enquiry_id FROM emails WHERE (subject ILIKE '%10917289%' OR from_addr ILIKE '%goutam%') AND enquiry_id IS NOT NULL)
        OR e.subject ILIKE '%couch%' ORDER BY e.enquiry_date DESC LIMIT 15`);
  await q("live mail: how many were forwarded copies (not addressed to marketing@)",
    `SELECT (to_addr ILIKE '%marketing@%' OR cc_addr ILIKE '%marketing@%') AS to_marketing, count(*) FROM emails WHERE source_file LIKE 'live-%' GROUP BY 1`);
  await q("classification kinds in last 60 days",
    `SELECT classification, count(*) FROM emails WHERE sent_at > now() - interval '60 days' GROUP BY 1 ORDER BY 2 DESC`);
  process.exit(0);
})();
