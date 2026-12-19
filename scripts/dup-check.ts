// READ-ONLY
// @ts-nocheck
import { getDb } from "../src/lib/db";
(async () => {
  const db = await getDb(); const q = async (s, p = []) => (await db.query(s, p)).rows;
  console.log("1446:", JSON.stringify(await q("SELECT id, duplicate_of, binned_at::text b, stage, status, legacy_ref FROM enquiries WHERE id IN (1446,1063)")));
  console.log("how many enquiries are marked duplicate_of something:", JSON.stringify(await q("SELECT count(*)::int n, count(*) FILTER (WHERE EXISTS (SELECT 1 FROM quotes q WHERE q.enquiry_id=e.id AND NOT q.is_test))::int with_quotes FROM enquiries e WHERE duplicate_of IS NOT NULL")));
  process.exit(0);
})();
