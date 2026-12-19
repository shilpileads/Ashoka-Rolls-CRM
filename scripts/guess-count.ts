// READ-ONLY: how many mails were attached to an enquiry only by the "latest enquiry of that company" guess.
// @ts-nocheck
import { getDb } from "../src/lib/db";
(async () => {
  const db = await getDb(); const q = async (s, p = []) => (await db.query(s, p)).rows;
  console.log("matched_by values:", JSON.stringify(await q("SELECT matched_by, count(*)::int n FROM emails WHERE mailbox='marketing' AND enquiry_id IS NOT NULL GROUP BY 1 ORDER BY n DESC LIMIT 12")));
  console.log("last 60 days, only a guess:", JSON.stringify(await q("SELECT count(*)::int mails, count(DISTINCT thread_hex)::int threads, count(DISTINCT enquiry_id)::int enquiries FROM emails WHERE mailbox='marketing' AND enquiry_id IS NOT NULL AND sent_at > now()-interval '60 days' AND matched_by LIKE '%latest_enquiry%' AND matched_by NOT LIKE '%thread%' AND matched_by NOT LIKE '%ref%' AND matched_by NOT LIKE '%legacy%'")));
  process.exit(0);
})();
