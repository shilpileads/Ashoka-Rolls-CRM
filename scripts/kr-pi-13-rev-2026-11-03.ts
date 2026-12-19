// K. R. Pulp & Papers PI ARL/2026-27/13: show the final version as Revision 1, with the first version kept as Revision 0 and a note of what changed.
// @ts-nocheck
import { getDb } from "../src/lib/db";
import fs from "node:fs";
import path from "node:path";
(async () => {
  const db = await getDb();
  const q = async (s: string, p: unknown[] = []) => (await db.query<any>(s, p)).rows;
  const cur = (await q("SELECT * FROM proforma_invoices WHERE pi_no='ARL/2026-27/13' ORDER BY id LIMIT 1"))[0];
  if (!cur) { console.log("PI not found"); process.exit(1); }
  if ((await q("SELECT 1 FROM proforma_invoices WHERE pi_no='ARL/2026-27/13' AND revision=0")).length > 1 || cur.revision > 0) { console.log("already has revisions"); process.exit(0); }
  const u = JSON.parse(fs.readFileSync("../data/kr-pi-13-final-undo-2026-11-03.json", "utf8"));
  const note = [
    "Coating rate | Rs 1.75 | Rs 1.7 (Tambour Ash Tan stays 3.5)",
    "Lock nuts | Rs 800 flat | 2 x Rs 700 = Rs 1,400 per roller, own line (not on the last item)",
    "Tambour (item 6) journal change | 2 x Rs 7,000 = Rs 14,000 | 2 x Rs 17,000 = Rs 34,000",
    "Price per roller, items 1, 3, 4 | Rs 30,799 | Rs 30,942",
    "Price per roller, items 2, 5, 8 | Rs 31,031 | Rs 31,168",
    "Item 6 | Rs 44,758 | Rs 65,358",
    "Item 7 | Rs 32,991 | Rs 33,072",
    "Item 9 | Rs 11,944 | Rs 11,603",
    "Total before GST (12 rollers) | Rs 3,68,044 | Rs 3,89,641",
    "CGST + SGST (9% each) | 33,124 + 33,124 | 35,068 + 35,068",
    "Grand total | Rs 4,34,292 | Rs 4,59,777",
  ].join("\n");
  await db.query("BEGIN");
  try {
    // the first version, kept as it was
    const v0 = (await q(`INSERT INTO proforma_invoices (enquiry_id, pi_no, pi_date, amount, pdf_url, quote_id, gst_pct, attn, source, bill_to_name, revision)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,0) RETURNING id`, [cur.enquiry_id, cur.pi_no, cur.pi_date, u.oldAmount, u.oldPdf, cur.quote_id, cur.gst_pct, cur.attn, cur.source, cur.bill_to_name]))[0].id;
    await db.query("UPDATE proforma_invoices SET revision=1, revision_note=$2 WHERE id=$1", [cur.id, note]);
    await db.query("INSERT INTO documents (enquiry_id, client_id, kind, name, url) SELECT $1, client_id, 'pi', $2, $3 FROM enquiries WHERE id=$1", [cur.enquiry_id, path.basename(u.oldPdf), "file:///" + u.oldPdf.split(path.sep).join("/")]);
    await db.query("INSERT INTO activity (enquiry_id, action, detail) VALUES ($1,'PI shown as Revision 1',$2)", [cur.enquiry_id, "ARL/2026-27/13: Revision 0 = first version (₹4,34,292), Revision 1 = final (₹4,59,777)"]);
    await db.query("COMMIT");
    fs.writeFileSync("../data/kr-pi-13-rev-undo-2026-11-03.json", JSON.stringify({ v0, v1: cur.id }));
    console.log("revision 0 row", v0, "| revision 1 row", cur.id);
  } catch (e) { await db.query("ROLLBACK"); console.log("FAILED", String(e.message)); }
  process.exit(0);
})();
