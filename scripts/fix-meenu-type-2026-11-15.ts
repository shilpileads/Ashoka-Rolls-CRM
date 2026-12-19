// The Meenu Paper Mills enquiry AR/ENQ/2026-27/0343 was entered as New Roller on the desk but saved as job work (a bug, fixed). Sets it to new roller. Stop the app first.
// @ts-nocheck
import { getDb } from "../src/lib/db";
(async () => {
  const db = await getDb();
  const r = await db.query("UPDATE enquiries SET enquiry_type='new_roll' WHERE enquiry_no='AR/ENQ/2026-27/0343' AND enquiry_type<>'new_roll' RETURNING id, enquiry_no");
  console.log("changed:", JSON.stringify(r.rows));
  const m = await db.query("SELECT id, enquiry_type, left(client_message,300) msg, (SELECT count(*) FROM enquiry_rolls WHERE enquiry_id=e.id)::int rolls, (SELECT count(*) FROM documents WHERE enquiry_id=e.id)::int docs FROM enquiries e WHERE enquiry_no='AR/ENQ/2026-27/0343'");
  console.log(JSON.stringify(m.rows));
  process.exit(0);
})();
