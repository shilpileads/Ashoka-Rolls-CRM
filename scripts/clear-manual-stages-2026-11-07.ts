// The "stage corrected by hand" records (manual_stage) were created by mistake by the app (no stage label is the person's to correct any more). Saves them, then clears them. Undo: data/manual-stages-undo-2026-11-07.json
// @ts-nocheck
import fs from "fs";
import { getDb } from "../src/lib/db";
(async () => {
  const db = await getDb();
  const rows = (await db.query(`SELECT thread_hex, manual_stage FROM mail_label_state2 WHERE manual_stage IS NOT NULL`)).rows;
  fs.writeFileSync("C:/AshokaRolls/data/manual-stages-undo-2026-11-07.json", JSON.stringify(rows, null, 1));
  await db.query(`UPDATE mail_label_state2 SET manual_stage=NULL WHERE manual_stage IS NOT NULL`);
  console.log("cleared", rows.length, "records");
  process.exit(0);
})();
