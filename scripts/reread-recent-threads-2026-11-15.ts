// Makes the app read the last 14 days' mail threads again, so each carries the kind of its NEWEST mail ("latest") for the new THIS MAIL chip. Only the stored readings are cleared; the app re-reads them in the background (a few cents). Stop the app first.
// @ts-nocheck
import { getDb } from "../src/lib/db";
(async () => {
  const db = await getDb();
  const n = (await db.query("SELECT count(*)::int n FROM mail_ai_read WHERE thread_hex IN (SELECT thread_hex FROM emails WHERE sent_at > now() - interval '14 days')")).rows[0].n;
  await db.query("DELETE FROM mail_ai_read WHERE thread_hex IN (SELECT thread_hex FROM emails WHERE sent_at > now() - interval '14 days')");
  console.log("readings cleared for re-reading:", n);
  process.exit(0);
})();
