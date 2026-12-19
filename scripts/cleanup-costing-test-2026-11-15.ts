// Removes the test costing I made while checking the dashboard on enquiry 10957 (Keryas, roller line 4951) and its activity lines. Stop the app first.
// @ts-nocheck
import { getDb } from "../src/lib/db";
(async () => {
  const db = await getDb(); const q = async (s: string, p: any[] = []) => (await db.query(s, p)).rows;
  console.log("before:", JSON.stringify(await q("SELECT id, enquiry_id, roll_id, status, total FROM enquiry_costings")));
  await db.query("DELETE FROM enquiry_costings WHERE enquiry_id=10957");
  await db.query("DELETE FROM activity WHERE enquiry_id=10957 AND action IN ('Costing saved','Costing approved','Costing approval withdrawn')");
  console.log("after:", JSON.stringify(await q("SELECT count(*)::int n FROM enquiry_costings")), "| cost_tables:", JSON.stringify(await q("SELECT name, max(version) v FROM cost_tables GROUP BY name ORDER BY name")));
  process.exit(0);
})();
