// READ-ONLY
// @ts-nocheck
import { getDb } from "../src/lib/db";
(async () => {
  const db = await getDb(); const q = async (s, p = []) => (await db.query(s, p)).rows;
  console.log("ai_cat x ai_verdict (marketing, unlinked, last 45d):", JSON.stringify(await q("SELECT ai_cat, ai_verdict, count(*)::int n FROM emails WHERE mailbox='marketing' AND enquiry_id IS NULL AND sent_at > now()-interval '45 days' GROUP BY 1,2 ORDER BY n DESC LIMIT 14")));
  console.log("junk-looking clients:", JSON.stringify(await q("SELECT id, name, hidden, COALESCE(not_a_company,false) nac, (SELECT count(*) FROM enquiries WHERE client_id=c.id)::int enq FROM clients c WHERE name ~* '^(dear|m/s|m-s|mr|ms|mrs|hi|hello)\b' OR name ILIKE '%ashoka rolls%' ORDER BY enq DESC LIMIT 12")));
  console.log("enquiry-class unlinked, sample subjects:", JSON.stringify(await q("SELECT left(subject,55) s, ai_cat, ai_verdict, confidence FROM emails WHERE mailbox='marketing' AND enquiry_id IS NULL AND classification='enquiry' AND sent_at > now()-interval '45 days' ORDER BY sent_at DESC LIMIT 8")));
  process.exit(0);
})();
