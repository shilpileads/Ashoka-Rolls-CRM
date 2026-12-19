// An enquiry whose Tally invoices are ALL settled (not on Tally's outstanding list) is "Paid", not "Invoiced".
// Changes the stored stage only: 'invoiced' / 'enquiry' -> 'paid', where every one of its Tally invoices is settled. Nothing else is touched.
// Undo file: data/undo-stage-from-tally-2026-11-11.json (id + old stage). Dry run by default; APPLY=1 writes. Stop the app first.
// @ts-nocheck
import fs from "fs";
import { getDb } from "../src/lib/db";
(async () => {
  const db = await getDb(); const q = async (s: string, p: any[] = []) => (await db.query(s, p)).rows;
  const rows = await q(`
    SELECT e.id, e.stage FROM enquiries e
    WHERE e.duplicate_of IS NULL AND e.stage IN ('invoiced','enquiry')
      AND EXISTS (SELECT 1 FROM invoices i WHERE i.enquiry_id=e.id AND i.tally_guid IS NOT NULL)
      AND NOT EXISTS (SELECT 1 FROM invoices i WHERE i.enquiry_id=e.id AND i.settled IS NOT TRUE)`);
  console.log("enquiries to move to Paid:", rows.length, JSON.stringify(rows.reduce((o, r) => (o[r.stage] = (o[r.stage] ?? 0) + 1, o), {})));
  if (process.env.APPLY !== "1") { console.log("DRY RUN - nothing written"); process.exit(0); }
  await db.transaction(async (tx) => {
    for (let k = 0; k < rows.length; k += 500) {
      const ids = rows.slice(k, k + 500).map((r) => r.id);
      await tx.query("UPDATE enquiries SET stage='paid' WHERE id = ANY($1::int[])", [ids]);
      await tx.query("INSERT INTO activity (enquiry_id, action, detail) SELECT x, 'Stage set to Paid', 'Tally shows every invoice of this enquiry as settled' FROM unnest($1::int[]) AS x", [ids]);
    }
  });
  fs.writeFileSync("C:/AshokaRolls/data/undo-stage-from-tally-2026-11-11.json", JSON.stringify(rows));
  console.log("DONE: stage set to Paid on", rows.length);
  process.exit(0);
})();
