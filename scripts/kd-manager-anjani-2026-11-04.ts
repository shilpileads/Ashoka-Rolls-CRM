// Sets Anjani as the sales manager on the Kailashidevi enquiry 5974 (the user confirmed). Undo: set sales_manager_id back to NULL on enquiry 5974.
// @ts-nocheck
import { getDb } from "../src/lib/db";
(async () => {
  const db = await getDb();
  const an = (await db.query("SELECT id FROM app_users WHERE name ILIKE 'anjani%' AND active LIMIT 1")).rows[0];
  const r = await db.query("UPDATE enquiries SET sales_manager_id=$1 WHERE id=5974 AND sales_manager_id IS NULL RETURNING id", [an.id]);
  if (r.rows.length) await db.query("INSERT INTO activity (enquiry_id, action, detail) VALUES (5974,'Sales manager set','Anjani')");
  console.log("updated", r.rows.length);
  process.exit(0);
})();
