// Reads an extra mailbox export (business mail only) and maps it into journeys. Usage: npx tsx scripts/ingest-business.ts sales.mbox sales
import path from "node:path";
import { getDb } from "../src/lib/db";
import { consolidate } from "../src/lib/ingest/consolidate";
import { ingestStatus, MAIL_DIR, startIngest } from "../src/lib/ingest/run";
const [file, mailbox] = process.argv.slice(2);
(async () => {
  await startIngest(path.join(MAIL_DIR, file), mailbox, { business: true });
  const st = ingestStatus(); const t0 = Date.now();
  while (st.running) {
    await new Promise((r) => setTimeout(r, 15000));
    console.log(`[${Math.round((Date.now() - t0) / 60000)} min] ${st.bytesTotal ? ((st.bytesDone / st.bytesTotal) * 100).toFixed(1) : 0}% read=${st.processed} skipped=${st.skipped} errors=${st.errors}`);
  }
  console.log("INGEST DONE", JSON.stringify(st.byKind), st.lastError ?? "");
  const db = await getDb();
  const r = await consolidate((x) => console.log(`[${x.step}] ${x.detail}`), { mailbox });
  await db.query("UPDATE emails SET inbox_status=NULL WHERE inbox_status='history' AND enquiry_id IS NOT NULL AND mailbox=$1", [mailbox]);
  console.log("CONSOLIDATED", JSON.stringify(r));
  console.log("ALL DONE");
  process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });
