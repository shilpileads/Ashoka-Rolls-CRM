// K. R. Pulp enquiry 1673 was marked won / stage pi although no PO or challan is on file: a proforma is not an order. Back to open / quoted.
// @ts-nocheck
import { getDb } from "../src/lib/db";
import fs from "node:fs";
(async () => {
  const db = await getDb();
  const b = (await db.query<any>("SELECT status, stage FROM enquiries WHERE id=1673")).rows[0];
  await db.query("UPDATE enquiries SET status='open', stage='quoted' WHERE id=1673 AND status='won' AND stage='pi'");
  await db.query("INSERT INTO activity (enquiry_id, action, detail) VALUES (1673,'Status corrected',$1)", [`Was ${b.status} / ${b.stage}: no PO or challan is recorded, a PI alone is not an order. Now open / quoted.`]);
  fs.writeFileSync("../data/kr-1673-status-undo-2026-11-03.json", JSON.stringify(b));
  console.log("was", b);
  process.exit(0);
})();
