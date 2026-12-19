// The enquiry saved from the desk lost its sales manager ("P.R. Sinha" did not match "P R Sinha"). Set it; the desk's matching is fixed too.
// @ts-nocheck
import { getDb } from "../src/lib/db";
(async () => {
  const db = await getDb();
  const u = (await db.query<any>("SELECT id FROM app_users WHERE regexp_replace(lower(name),'[^a-z]','','g')='prsinha' LIMIT 1")).rows[0];
  const r = await db.query("UPDATE enquiries SET sales_manager_id=$1 WHERE id=5908 AND sales_manager_id IS NULL", [u.id]);
  console.log("manager", u.id, "updated", r.affectedRows);
  process.exit(0);
})();
