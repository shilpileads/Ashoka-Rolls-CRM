import { getDb } from "../src/lib/db";
(async () => {
  const db = await getDb();
  const NAME = "Unsorted contacts (from emails)";
  let id = (await db.query<{ id: number }>("SELECT id FROM clients WHERE name=$1", [NAME])).rows[0]?.id;
  if (!id) id = (await db.query<{ id: number }>(
    "INSERT INTO clients (name, customer_type, market_type, not_a_company, hidden, manual_hidden) VALUES ($1,'New Prospect','Domestic',true,true,true) RETURNING id", [NAME])).rows[0].id;
  const r = await db.query("UPDATE contacts SET client_id=$1, is_primary=false WHERE client_id IN (SELECT id FROM clients WHERE name ILIKE 'ashoka%')", [id]);
  console.log("parked contacts:", r.affectedRows, "into client", id);
  process.exit(0);
})();
