import { getDb } from "../src/lib/db";
(async () => {
  const db = await getDb();
  await db.query("UPDATE clients SET manual_hidden=true, hidden=true, name=$2 WHERE id=$1", [618, "Inter-unit invoices (Ashoka Rolls Manufacturers LLP -> Ashoka Rolls LLP, Kheda)"]);
  const r = (await db.query<any>("SELECT count(*)::int n FROM clients WHERE not_a_company AND NOT in_tally AND NOT hidden")).rows[0];
  console.log("still to decide:", r.n);
  process.exit(0);
})();
