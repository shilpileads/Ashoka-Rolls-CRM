// READ-ONLY
// @ts-nocheck
import { getDb } from "../src/lib/db";
(async () => {
  const db = await getDb(); const q = async (s, p = []) => (await db.query(s, p)).rows;
  console.log("by mailbox:", JSON.stringify(await q("SELECT mailbox, count(*)::int n, count(thread_hex)::int with_thread FROM emails GROUP BY 1 ORDER BY 2 DESC")));
  console.log("classification x linked x review:", JSON.stringify(await q("SELECT classification, (enquiry_id IS NOT NULL) linked, COALESCE(needs_review,false) review, direction, count(*)::int n FROM emails WHERE mailbox='marketing' GROUP BY 1,2,3,4 ORDER BY n DESC LIMIT 30")));
  console.log("inbox_status:", JSON.stringify(await q("SELECT inbox_status, count(*)::int n FROM emails WHERE mailbox='marketing' GROUP BY 1 ORDER BY 2 DESC")));
  console.log("sample thread_hex:", JSON.stringify(await q("SELECT thread_hex, thread_id FROM emails WHERE thread_hex IS NOT NULL ORDER BY sent_at DESC LIMIT 3")));
  console.log("threads:", JSON.stringify(await q("SELECT count(DISTINCT thread_hex)::int n FROM emails WHERE mailbox='marketing' AND thread_hex IS NOT NULL")));
  console.log("settings table:", JSON.stringify(await q("SELECT key FROM settings WHERE key ~ 'mail' LIMIT 5")));
  process.exit(0);
})();
