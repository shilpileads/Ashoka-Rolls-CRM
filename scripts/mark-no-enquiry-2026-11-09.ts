// Enquiries the app made FROM a PO or quotation (numbers PO/… and Q/…) that have no enquiry mail anywhere on them: the enquiry came verbally / outside the mailbox, so they are marked "no enquiry on file" (the tracker then says so
// instead of showing the PO's date as the enquiry date). Only the flag changes. Undo: data/undo-no-enquiry-2026-11-09.json (the ids): set no_enquiry_on_file back to false for them.
// @ts-nocheck
import fs from "fs";
import { getDb } from "../src/lib/db";
(async () => {
  const db = await getDb();
  const where = `COALESCE(e.no_enquiry_on_file,false) = false AND e.duplicate_of IS NULL AND (e.enquiry_no LIKE 'PO/%' OR e.enquiry_no LIKE 'Q/%')
    AND NOT EXISTS (SELECT 1 FROM emails m WHERE m.enquiry_id=e.id AND m.direction='in' AND lower(m.classification)='enquiry')
    AND (EXISTS (SELECT 1 FROM purchase_orders p WHERE p.enquiry_id=e.id) OR EXISTS (SELECT 1 FROM proforma_invoices pi WHERE pi.enquiry_id=e.id) OR EXISTS (SELECT 1 FROM quotes q WHERE q.enquiry_id=e.id AND NOT q.is_test))`;
  const ids = (await db.query(`SELECT e.id FROM enquiries e WHERE ${where}`)).rows.map((r) => r.id);
  console.log("to mark as 'no enquiry on file':", ids.length);
  if (process.argv.includes("--apply") && ids.length) {
    fs.writeFileSync("C:/AshokaRolls/data/undo-no-enquiry-2026-11-09.json", JSON.stringify(ids));
    await db.query(`UPDATE enquiries SET no_enquiry_on_file=true WHERE id = ANY($1::int[])`, [ids]);
    console.log("done; undo ids saved");
  }
  process.exit(0);
})();
