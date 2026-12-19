// Free, certain links: a mail in the same conversation (thread) as a linked mail belongs to the same enquiry; a mail that names a known quotation number belongs to that quotation's enquiry.
// Also names the source of enquiries that were made from Credflow invoices. App STOPPED.   npx tsx scripts/link-quick.ts [--apply]
import { query, run } from "../src/lib/db";
const APPLY = process.argv.includes("--apply");
const BIZ = "('enquiry','quotation','revised_quotation','po','pi','invoice','invoice_issued','payment','revision_request','regret')";
(async () => {
  const thread = await query<{ gmail_msg_id: string; enquiry_id: number; client_id: number | null }>(
    `SELECT m.gmail_msg_id, t.enquiry_id, t.client_id FROM emails m JOIN LATERAL (SELECT enquiry_id, client_id FROM emails x WHERE x.thread_id=m.thread_id AND x.enquiry_id IS NOT NULL GROUP BY enquiry_id, client_id ORDER BY count(*) DESC LIMIT 1) t ON true
     WHERE m.enquiry_id IS NULL AND m.thread_id IS NOT NULL AND m.classification IN ${BIZ}`);
  const byQuote = await query<{ gmail_msg_id: string; enquiry_id: number; client_id: number }>(
    `SELECT DISTINCT ON (m.gmail_msg_id) m.gmail_msg_id, q.enquiry_id, e.client_id FROM emails m, jsonb_array_elements_text(m.refs->'quote') r(ref)
     JOIN quotes q ON upper(q.quote_no)=upper(r.ref) JOIN enquiries e ON e.id=q.enquiry_id WHERE m.enquiry_id IS NULL AND m.refs ? 'quote' AND m.classification IN ${BIZ}`);
  const src = await query<{ n: number }>("SELECT count(*)::int n FROM enquiries WHERE duplicate_of IS NULL AND source IS NULL AND subject ILIKE 'Invoice record from Credflow%'");
  console.log(`thread links: ${thread.length}; quote-number links: ${byQuote.length}; enquiries to name 'Invoice (Credflow)': ${src[0].n}`);
  if (!APPLY) process.exit(0);
  for (const r of [...thread, ...byQuote]) await run("UPDATE emails SET enquiry_id=$2, client_id=COALESCE($3, client_id), matched_by='gap-fill' WHERE gmail_msg_id=$1 AND enquiry_id IS NULL", [r.gmail_msg_id, r.enquiry_id, r.client_id]);
  await run("UPDATE enquiries SET source='Invoice (Credflow)' WHERE duplicate_of IS NULL AND source IS NULL AND subject ILIKE 'Invoice record from Credflow%'");
  console.log("written");
  process.exit(0);
})();
