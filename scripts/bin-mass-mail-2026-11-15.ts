// Bins 14 enquiries that are mass mail / exhibition invitations / auto-alerts / a bounce, made into enquiries by the import. NOT Smart Technika (10990) and NOT NASKA (5137): those are real.
// Each is re-checked first (still open, still at "enquiry", never quoted, nothing sent by us). Binned = restorable from the Bin. Undo: data/undo-mass-mail-2026-11-15.json. Stop the app first.
// @ts-nocheck
import fs from "fs";
import { getDb } from "../src/lib/db";
(async () => {
  const db = await getDb(); const q = async (s: string, p: any[] = []) => (await db.query(s, p)).rows;
  const ids = [1663, 1664, 3169, 3167, 3164, 1683, 2278, 1725, 1762, 3680, 1779, 3660, 2902, 2576];
  const ok = await q(`SELECT e.id, c.name client, left(e.subject,50) s FROM enquiries e JOIN clients c ON c.id=e.client_id
    WHERE e.id = ANY($1::int[]) AND e.duplicate_of IS NULL AND e.status='open' AND e.stage='enquiry'
      AND NOT EXISTS (SELECT 1 FROM quotes x WHERE x.enquiry_id=e.id AND NOT x.is_test) AND NOT EXISTS (SELECT 1 FROM emails o WHERE o.enquiry_id=e.id AND o.direction='out')`, [ids]);
  console.log("to bin:", ok.length, "of", ids.length);
  if (ok.length !== ids.length) console.log("skipped (changed since the list):", ids.filter((i) => !ok.some((o) => o.id === i)).join(", "));
  fs.writeFileSync("C:/AshokaRolls/data/undo-mass-mail-2026-11-15.json", JSON.stringify(ok.map((o) => o.id)));
  await db.transaction(async (tx) => {
    for (const o of ok) {
      await tx.query("UPDATE enquiries SET duplicate_of=id, binned_at=now() WHERE id=$1", [o.id]);
      await tx.query("INSERT INTO activity (enquiry_id, action, detail) VALUES ($1,'Binned: not an enquiry','Mass mail / invitation / auto-alert turned into an enquiry by the import')", [o.id]);
    }
  });
  console.log("DONE: binned", ok.length);
  process.exit(0);
})();
