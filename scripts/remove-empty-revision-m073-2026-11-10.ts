// Removes the EMPTY Revision 1 (quote id 1128, ARLLP/SSPMPL/2026-27/M073, enquiry 4358): no lines, subtotal 0 - it only came from a mail that said dynamic balancing was added; no revision was ever made.
// The original (id 793) becomes the live quotation again and keeps the PDF that was on the revision. Anything that pointed at the revision points at the original. Undo: data/undo-m073-revision-2026-11-10.json. Stop the app first.
// @ts-nocheck
import fs from "fs";
import { getDb } from "../src/lib/db";
(async () => {
  const db = await getDb();
  const rev = (await db.query("SELECT * FROM quotes WHERE id=1128")).rows[0];
  const orig = (await db.query("SELECT * FROM quotes WHERE id=793")).rows[0];
  const lines = (await db.query("SELECT * FROM quote_lines WHERE quote_id=1128")).rows;
  if (!rev || !orig || rev.enquiry_id !== 4358 || orig.enquiry_id !== 4358 || rev.revision !== 1 || Number(rev.subtotal ?? 0) !== 0 || lines.length) { console.log("not the expected empty revision - nothing changed", JSON.stringify({ rev: !!rev, orig: !!orig, sub: rev?.subtotal, lines: lines.length })); process.exit(1); }
  const refs = { po: (await db.query("SELECT id FROM purchase_orders WHERE quote_id=1128")).rows, pi: (await db.query("SELECT id FROM proforma_invoices WHERE quote_id=1128")).rows };
  fs.writeFileSync("C:/AshokaRolls/data/undo-m073-revision-2026-11-10.json", JSON.stringify({ rev, orig, lines, refs }));
  await db.transaction(async (tx) => {
    await tx.query("UPDATE purchase_orders SET quote_id=793 WHERE quote_id=1128");
    await tx.query("UPDATE proforma_invoices SET quote_id=793 WHERE quote_id=1128");
    await tx.query("UPDATE quotes SET status='sent', pdf_url=COALESCE(pdf_url, $1) WHERE id=793", [rev.pdf_url]);
    await tx.query("DELETE FROM quotes WHERE id=1128");
    await tx.query("INSERT INTO activity (enquiry_id, action, detail) VALUES (4358,'Empty revision removed','M073 Revision 1 had no lines (only a mail about dynamic balancing); the original is the live quotation again')");
  });
  console.log("done. now:", JSON.stringify((await db.query("SELECT id, revision, status, subtotal::float8 sub, pdf_url IS NOT NULL has_pdf FROM quotes WHERE enquiry_id=4358 ORDER BY id")).rows), "repointed:", JSON.stringify(refs));
  process.exit(0);
})();
