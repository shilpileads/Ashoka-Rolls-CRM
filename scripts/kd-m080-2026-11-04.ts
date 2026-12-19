// Records quotation M080 (made outside the app, 04.11.2026) on enquiry 5974 (Kailashidevi spare backing/applicator rolls) and fills the roller specs from it. Not marked sent (not told).
// Undo: delete quote M080 (and its lines); roller spec values before: shell/coating fields were empty.
// @ts-nocheck
import { getDb } from "../src/lib/db";
import fs from "node:fs";
import path from "node:path";
(async () => {
  const db = await getDb(); const q = async (s, p = []) => (await db.query(s, p)).rows;
  const NO = "ARLLP/SSPMPL/2026-27/M080", E = 5974;
  if ((await q("SELECT 1 FROM quotes WHERE quote_no=$1", [NO])).length) { console.log("already recorded"); process.exit(0); }
  const pdf = path.resolve(process.cwd(), "..", "data", "attachments", "manager", "Kailashidevi Pulps and Paper Products - Quotation for New Rollers - ARLLP-SSPMPL-2026-27-M080.pdf");
  if (!fs.existsSync(pdf)) { console.log("pdf missing"); process.exit(1); }
  const rolls = await q("SELECT id, line_no FROM enquiry_rolls WHERE enquiry_id=$1 ORDER BY line_no", [E]);
  if (rolls.length !== 2) { console.log("unexpected rolls", rolls.length); process.exit(1); }
  const usr = (await q("SELECT id,name FROM app_users WHERE name ILIKE 'anjani%' LIMIT 1"))[0];
  await db.query("BEGIN");
  try {
    await db.query("UPDATE enquiry_rolls SET shell_od=555, shell_thk=40, our_coating='Ash Kote', coating_thickness='22.5', other_spec='Without bearing and bearing housing. Hardness 70 Shore A. M.S. seamless pipe, C.I. gudgeons, EN-9 journals, dynamic balance as required.' WHERE id=$1", [rolls[0].id]);
    await db.query("UPDATE enquiry_rolls SET shell_od=295, shell_thk=17, our_coating='Ash Mate', coating_thickness='12.5', other_spec='Without bearing and bearing housing. Hardness 85 Shore A. M.S. seamless pipe, C.I. gudgeons, EN-9 journals, dynamic balance as required.' WHERE id=$1", [rolls[1].id]);
    const qid = (await q(`INSERT INTO quotes (quote_no, enquiry_id, revision, quote_date, status, subtotal, gst_pct, validity, delivery, rate_terms, payment_terms, gst_terms, pdf_url, own_pdf, sales_name, sales_phone, bill_to_name, bill_to_place, internal_notes)
      VALUES ($1,$2,0,'2026-11-04','draft',904000,18,'15 Days','At earliest','Ex- Our Works, Ghaziabad and Taxes, Packing & Freight Extra.','50% advance & balance against P.I.','18% Extra',$3,true,'Anjani','+91-9871986810','Kailashidevi Pulps and Paper Products','Kashipur, Uttarakhand','Made outside the app, dated 04.11.2026. Not yet marked sent or approved.') RETURNING id`, [NO, E, pdf]))[0].id;
    await db.query("INSERT INTO quote_lines (quote_id, line_no, roll_id, description, qty, unit_price) VALUES ($1,1,$2,$3,1,700000),($1,2,$4,$5,1,204000)", [qid, rolls[0].id,
      "New Backing Roller\nWithout bearing and bearing housing\nFinished Diameter : 600 mm\nFace Length : 3950 mm\nPipe OD : 555 mm\nShell Thickness : 40 mm\nCoating : Ash Kote, thickness 22.5 mm\nHardness : 70 Shore A", rolls[1].id,
      "New Applicator Roller\nWithout bearing and bearing housing\nFinished Diameter : 320 mm\nFace Length : 3950 mm\nPipe OD : 295 mm\nShell Thickness : 17 mm\nCoating : Ash Mate, thickness 12.5 mm\nHardness : 85 Shore A"]);
    await db.query("UPDATE enquiries SET stage='quoted' WHERE id=$1", [E]);
    await db.query("INSERT INTO activity (enquiry_id, action, detail) VALUES ($1,'Quotation recorded (made outside the app)',$2)", [E, `${NO} - Rs 9,04,000 ex GST - 04.11.2026`]);
    await db.query("COMMIT");
    console.log("recorded quote", qid, "| Anjani user:", usr ? usr.name : "none");
  } catch (err) { await db.query("ROLLBACK"); console.log("FAILED", String(err.message)); }
  process.exit(0);
})();
