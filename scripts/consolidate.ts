// Consolidates stored emails into enquiries / quotes / orders. Run with the web app STOPPED:
//   npx tsx scripts/consolidate.ts
import { consolidate } from "../src/lib/ingest/consolidate";

consolidate((r) => console.log(`[${r.step}] ${r.detail}`))
  .then((r) => { console.log("DONE", JSON.stringify(r)); process.exit(0); })
  .catch((e) => { console.error(e); process.exit(1); });
