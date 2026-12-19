// Lets the app run the "0 Quotation" action again on the Paper Expert thread (its offer PDF number has a space: ARLLP/PEI/2026-27/ M110, which the reader now accepts).
// Removes only the "done" mark; the next Gmail label pass (within 3 minutes) records the quotation. Stop the app first. Undo: nothing to undo (the action just runs again).
// @ts-nocheck
import { getDb } from "../src/lib/db";
(async () => {
  const db = await getDb();
  const r = await db.query("DELETE FROM mail_action_done WHERE thread_hex='1a1a20cdc57d44ef' AND label='0 Quotation' RETURNING thread_hex");
  console.log("done-mark removed:", r.rows.length);
  process.exit(0);
})();
