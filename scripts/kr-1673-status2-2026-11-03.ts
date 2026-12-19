// @ts-nocheck
import { getDb } from "../src/lib/db";
(async () => {
  const db = await getDb();
  await db.query("UPDATE enquiries SET status='open', stage='quoted' WHERE id=1673");
  const r = (await db.query<any>("SELECT status, stage, with_mgr FROM enquiries WHERE id=1673")).rows[0];
  console.log("now", r);
  process.exit(0);
})();
