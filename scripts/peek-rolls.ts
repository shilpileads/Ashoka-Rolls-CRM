import { getDb } from "../src/lib/db";
(async () => {
  const db = await getDb();
  const q = async (t: string, sql: string) => { console.log("\n== " + t); console.table((await db.query(sql)).rows); };
  await q("roll_type values that are really quantities",
    `SELECT roll_type, count(*) n FROM enquiry_rolls WHERE roll_type ~* '^\s*\d+\s*(no|nos|nos\.|pcs|pc|numbers?)?\s*$' OR roll_type ~* '^\s*(qty|quantity)' GROUP BY 1 ORDER BY 2 DESC LIMIT 15`);
  await q("most common roll_type values",
    `SELECT roll_type, count(*) n FROM enquiry_rolls GROUP BY 1 ORDER BY 2 DESC LIMIT 25`);
  await q("sample: Vishwanath JW-26-27/0146 rolls + subject",
    `SELECT r.id, r.roll_type, r.coating, r.qty, r.dia, r.fl, r.other_spec, left(e.subject,80) subject, left(e.remarks,120) remarks
     FROM enquiries e JOIN enquiry_rolls r ON r.enquiry_id=e.id WHERE e.ref='JW-26-27/0146'`);
  await q("quote dated before its enquiry",
    `SELECT count(*) AS n, count(*) FILTER (WHERE e.enquiry_date - q.quote_date > 30) AS over_30d FROM quotes q JOIN enquiries e ON e.id=q.enquiry_id WHERE q.quote_date < e.enquiry_date`);
  await q("examples (Shreyans etc.)",
    `SELECT COALESCE(e.ref,e.enquiry_no) ref, c.name, e.enquiry_date::text enq_date, e.received_at::date::text recv, e.source, q.quote_no, q.quote_date::text, q.sent_at::date::text sent, q.id
     FROM quotes q JOIN enquiries e ON e.id=q.enquiry_id JOIN clients c ON c.id=e.client_id
     WHERE q.quote_date < e.enquiry_date AND e.enquiry_date > '2026-08-01' ORDER BY e.enquiry_date DESC LIMIT 12`);
  await q("how those enquiries were made",
    `SELECT e.source, count(*) FROM quotes q JOIN enquiries e ON e.id=q.enquiry_id WHERE q.quote_date < e.enquiry_date GROUP BY 1 ORDER BY 2 DESC`);
  process.exit(0);
})();
