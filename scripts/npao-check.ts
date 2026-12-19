// READ-ONLY: the NPAO Svetogorsk and Artec mails of early November, and the enquiries they are filed on.
// @ts-nocheck
import { getDb } from "../src/lib/db";
(async () => {
  const db = await getDb(); const q = async (s, p = []) => (await db.query(s, p)).rows;
  const mails = await q(`SELECT m.sent_at::date::text d, m.direction, m.classification, m.matched_by, m.enquiry_id, e.enquiry_date::text enq_date, e.duplicate_of, left(c.name,26) co, left(m.subject,60) subj
    FROM emails m LEFT JOIN enquiries e ON e.id=m.enquiry_id LEFT JOIN clients c ON c.id=COALESCE(e.client_id, m.client_id)
    WHERE m.mailbox='marketing' AND m.sent_at >= '2026-10-30' AND (c.name ILIKE '%svetogor%' OR c.name ILIKE '%npao%' OR c.name ILIKE '%artec%' OR m.subject ILIKE '%Sv00-0245%' OR m.from_addr ILIKE '%artec%' OR m.from_addr ILIKE '%svetogor%') ORDER BY m.sent_at DESC LIMIT 12`);
  for (const m of mails) console.log(JSON.stringify(m));
  const ids = [...new Set(mails.map((m) => m.enquiry_id).filter(Boolean))];
  for (const id of ids) console.log("enquiry", id, JSON.stringify(await q("SELECT e.id, e.enquiry_date::text d, e.enquiry_type, left(e.subject,40) s, e.status, (SELECT count(*) FROM purchase_orders WHERE enquiry_id=e.id)::int pos, (SELECT count(*) FROM invoices WHERE enquiry_id=e.id)::int invs, (SELECT count(*) FROM enquiries x WHERE x.client_id=e.client_id AND x.duplicate_of IS NULL)::int company_enquiries FROM enquiries e WHERE e.id=$1", [id])));
  process.exit(0);
})();
