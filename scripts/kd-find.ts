// @ts-nocheck
import { getDb } from "../src/lib/db";
(async () => {
  const db = await getDb(); const q = async (s, p = []) => (await db.query(s, p)).rows;
  console.log(await q("SELECT id,name,in_tally,hidden,city,state FROM clients WHERE name ILIKE '%kailash%' OR name ILIKE '%kailas%' OR name ILIKE '%kashipur%' OR name ILIKE '%devi pulp%' OR city ILIKE '%kashipur%' LIMIT 10").catch(async()=>await q("SELECT id,name,in_tally,hidden FROM clients WHERE name ILIKE '%kailash%' OR name ILIKE '%kailas%' OR name ILIKE '%devi pulp%' LIMIT 10")));
  console.log(await q("SELECT id,client_id,enquiry_date::text d,ref,left(subject,50) s FROM enquiries WHERE client_id IN (SELECT id FROM clients WHERE name ILIKE '%kailash%' OR name ILIKE '%kailas%') ORDER BY id DESC LIMIT 6"));
  process.exit(0);
})();
