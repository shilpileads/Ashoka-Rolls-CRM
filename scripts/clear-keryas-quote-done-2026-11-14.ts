// Lets the "0 Quotation" action run again on the Keryas thread (its earlier run only filed the mails; no quotation was recorded). Stop the app first.
// @ts-nocheck
import { getDb } from "../src/lib/db";
(async () => {
  const db = await getDb();
  const r = await db.query("DELETE FROM mail_action_done WHERE thread_hex='1a1af34b57ec1896' AND label='0 Quotation' RETURNING label");
  console.log("cleared:", JSON.stringify(r.rows));
  process.exit(0);
})();
