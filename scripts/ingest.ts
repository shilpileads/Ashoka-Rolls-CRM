// Reads one mailbox export (.mbox) into the app database, as its own process (not inside the web server).
// Usage (from C:\AshokaRolls\app, with the web app STOPPED):  npx tsx scripts/ingest.ts marketing.mbox marketing
import path from "node:path";
import { ingestStatus, MAIL_DIR, startIngest } from "../src/lib/ingest/run";

const [file, mailbox = "marketing"] = process.argv.slice(2);
if (!file) {
  console.error("Usage: npx tsx scripts/ingest.ts <file.mbox in data/mail> [mailbox]");
  process.exit(1);
}

async function main() {
  await startIngest(path.join(MAIL_DIR, file), mailbox);
  const st = ingestStatus();
  const t0 = Date.now();
  while (st.running) {
    await new Promise((r) => setTimeout(r, 10000));
    const pct = st.bytesTotal ? ((st.bytesDone / st.bytesTotal) * 100).toFixed(1) : "0";
    console.log(
      `[${Math.round((Date.now() - t0) / 60000)} min] ${pct}%  read=${st.processed} skipped=${st.skipped} errors=${st.errors} ` +
      `enq=${st.newEnquiries} quotes=${st.newQuotes} clients=${st.newClients} review=${st.review}`,
    );
  }
  console.log("DONE", JSON.stringify(st.byKind));
  if (st.lastError) console.log("note:", st.lastError);
  process.exit(0);
}
main().catch((e) => { console.error(e); process.exit(1); });
