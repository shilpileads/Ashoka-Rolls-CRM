// After the Gmail labels were renamed (5.x stages -> 6.x, "how it came" 4 -> 7), the app's record of what it put on each thread is renamed the same way, and automatic tagging (last 60 days) is switched on.
// Undo: set mail_labels_auto back to '0'.
// @ts-nocheck
import { getDb } from "../src/lib/db";
(async () => {
  const db = await getDb();
  const r = await db.query(`UPDATE mail_label_state2 SET applied = COALESCE((SELECT jsonb_agg(CASE WHEN e ~ '^5\\.(1|2|3|4|5|6|7|8|9|91|92|93) ' THEN '6.' || substr(e,3) WHEN e ~ '^4 ' THEN '7 ' || substr(e,3) ELSE e END) FROM jsonb_array_elements_text(applied) e), '[]'::jsonb)`);
  console.log("threads' records renamed:", r.affectedRows);
  await db.query("INSERT INTO settings (key, value) VALUES ('mail_labels_auto','1') ON CONFLICT (key) DO UPDATE SET value='1'");
  console.log("automatic tagging:", (await db.query("SELECT value FROM settings WHERE key='mail_labels_auto'")).rows[0]);
  process.exit(0);
})();
