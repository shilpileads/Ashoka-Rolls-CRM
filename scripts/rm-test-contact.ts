// @ts-nocheck
import { getDb } from "../src/lib/db";
(async () => {
  const db = await getDb();
  const r = await db.query("DELETE FROM contacts WHERE client_id=149 AND email='zz.test.person@example.com' RETURNING id");
  console.log("deleted", r.rows.length, "| Meenu contacts left:", (await db.query("SELECT count(*)::int n FROM contacts WHERE client_id=149")).rows[0].n);
  process.exit(0);
})();
