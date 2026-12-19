// Switches on the automatic Gmail tagging of new mail (tags only; nothing is moved unless the person puts "Ashoka/Move out of inbox" on a thread).
// @ts-nocheck
import { getDb } from "../src/lib/db";
(async () => {
  const db = await getDb();
  await db.query("INSERT INTO settings (key, value) VALUES ('mail_labels_auto','1') ON CONFLICT (key) DO UPDATE SET value='1'");
  console.log("auto tagging on:", (await db.query("SELECT value FROM settings WHERE key='mail_labels_auto'")).rows[0]);
  process.exit(0);
})();
