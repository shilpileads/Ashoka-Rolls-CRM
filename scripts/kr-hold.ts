import { getDb } from "../src/lib/db";
(async () => {
  const db = await getDb();
  await db.query("ALTER TABLE enquiries ADD COLUMN IF NOT EXISTS reply_hold text");
  const note = "Sinha Ji (14 Oct): ignore K R Paper's mail reminders. Kapil is finalising the rate; reply only after that.";
  await db.query("UPDATE enquiries SET reply_hold=$1, remarks=CASE WHEN remarks IS NULL OR remarks='' THEN $1 ELSE $1 || ' | ' || remarks END WHERE id IN (813,1673)", [note]);
  await db.query("UPDATE emails SET inbox_status='handled' WHERE inbox_status='reply' AND enquiry_id IN (813,1673)");
  for (const id of [813, 1673]) await db.query("INSERT INTO activity (enquiry_id, action, detail) VALUES ($1,'Replies on hold', $2)", [id, note]);
  console.table((await db.query("SELECT id, left(reply_hold,60) hold, with_mgr FROM enquiries WHERE id IN (813,1673)")).rows);
  process.exit(0);
})();
