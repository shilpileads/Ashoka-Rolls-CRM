// Test only: sends quotation M081 from the quotation page's own send action, to marketing@ashokarolls.com (our own address, so it is NOT marked sent and no client is contacted).
// @ts-nocheck
import { getDb } from "../src/lib/db";
(async () => {
  const db = await getDb();
  const { sendQuote } = await import("../src/lib/actions");
  const before = (await db.query("SELECT status, emailed_at, sent_at FROM quotes WHERE id=2179")).rows[0];
  const f = new FormData(); f.set("id", "2179"); f.set("to", "marketing@ashokarolls.com"); f.set("subject", "TEST - Quotation M081 (internal test, ignore)"); f.set("body", "Internal test of the Send email button. Please ignore.");
  try { await sendQuote(f); console.log("no redirect?"); } catch (e) { console.log("result:", String(e.digest ?? e.message).slice(0, 200)); }
  console.log("before", before, "after", (await db.query("SELECT status, emailed_at, sent_at FROM quotes WHERE id=2179")).rows[0]);
  process.exit(0);
})();
