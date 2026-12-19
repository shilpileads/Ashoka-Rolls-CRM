// Switches OFF the automatic Gmail tagging of new mail, while the label design is being decided. Undo: set mail_labels_auto back to '1'.
// @ts-nocheck
import { getDb } from "../src/lib/db";
(async () => {
  const db = await getDb();
  await db.query("INSERT INTO settings (key, value) VALUES ('mail_labels_auto','0') ON CONFLICT (key) DO UPDATE SET value='0'");
  console.log("automatic tagging:", (await db.query("SELECT value FROM settings WHERE key='mail_labels_auto'")).rows[0]);
  process.exit(0);
})();
