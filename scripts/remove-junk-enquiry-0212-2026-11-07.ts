// Removes the junk enquiry AR/ENQ/2026-27/0212 (a freight offer, not an enquiry). Approved by the person on 2026-11-07.
// Saves the exact rows first (data/undo-enquiry-0212-2026-11-07.json), unlinks its 2 mails (they stay as mails), deletes the enquiry row and its audit row. Undo: scripts/undo-enquiry-0212-2026-11-07.ts
// @ts-nocheck
import fs from "fs";
import { getDb } from "../src/lib/db";
(async () => {
  const db = await getDb();
  const e = (await db.query(`SELECT * FROM enquiries WHERE enquiry_no='AR/ENQ/2026-27/0212'`)).rows[0];
  if (!e) { console.log("already gone"); process.exit(0); }
  const id = e.id;
  const audit = (await db.query(`SELECT * FROM enquiry_audit WHERE enquiry_id=$1`, [id])).rows;
  const mails = (await db.query(`SELECT gmail_msg_id, enquiry_id, matched_by FROM emails WHERE enquiry_id=$1`, [id])).rows;
  const other = [];
  for (const t of (await db.query(`SELECT table_name FROM information_schema.columns WHERE column_name='enquiry_id' AND table_schema='public'`)).rows.map((r) => r.table_name)) {
    if (["emails", "enquiry_audit"].includes(t)) continue;
    const n = (await db.query(`SELECT count(*)::int n FROM ${t} WHERE enquiry_id=$1`, [id])).rows[0].n;
    if (n) other.push(`${t}:${n}`);
  }
  if (other.length) { console.log("STOP: other records still point to it:", other.join(", "), "- nothing changed"); process.exit(1); }
  fs.writeFileSync("C:/AshokaRolls/data/undo-enquiry-0212-2026-11-07.json", JSON.stringify({ enquiry: e, audit, mails }, null, 1));
  await db.query(`UPDATE emails SET enquiry_id=NULL, matched_by='junk enquiry removed' WHERE enquiry_id=$1`, [id]);
  await db.query(`DELETE FROM enquiry_audit WHERE enquiry_id=$1`, [id]);
  await db.query(`DELETE FROM enquiries WHERE id=$1`, [id]);
  console.log("removed enquiry", id, "| mails unlinked:", mails.length, "| audit rows:", audit.length, "| undo file saved");
  process.exit(0);
})();
