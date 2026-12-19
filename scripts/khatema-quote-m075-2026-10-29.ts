// Records Mohit's quotation M075 (made outside the app, given to P.R. Sinha on WhatsApp, not sent to the client) on the Khatema new-roll enquiry 5545.
import { getDb } from "../src/lib/db";
import fs from "node:fs";
(async () => {
  const db = await getDb();
  const q = async (sql: string, p: unknown[] = []) => (await db.query<any>(sql, p)).rows;
  const NO = "ARLLP/SSPMPL/2026-27/M075", ENQ = 5545;
  if ((await q("SELECT 1 FROM quotes WHERE quote_no=$1", [NO])).length) { console.log("already recorded"); process.exit(0); }
  const roll = (await q("SELECT id FROM enquiry_rolls WHERE enquiry_id=$1 ORDER BY line_no LIMIT 1", [ENQ]))[0];
  const pdf = "C:\AshokaRolls\data\attachments\manager\Khatema Fibres - Quotation for New BDR M.G. Touch Roll - 27.10.2026.pdf";
  const desc = [
    "New M.G. Touch Roll (BDR) For PM-3 With Ash Tech Press BD Rubber Coating",
    "Complete to Size : Dia 700 X 4000 mm FL.",
    "Pipe Size : OD 650 X 4000 mm.",
    "Shell Thickness : 55 mm.",
    "Rubber Coating : 25 mm thk., 92° Shore A",
    "Bearing No : 23252 CCK/W33",
    "Sleeve : H-2352 A",
    "Bearing center : 4650mm.",
    "As per Drawing No : KFL/PM-3/317",
  ].join("\n");
  await db.query("BEGIN");
  try {
    const id = (await q(
      `INSERT INTO quotes (quote_no, enquiry_id, revision, quote_date, status, subtotal, gst_pct, validity, delivery, rate_terms, payment_terms, gst_terms, pdf_url,
                           sent_via, handed_at, handed_to, handed_via, sales_name, sales_phone, bill_to_name, internal_notes)
       VALUES ($1,$2,0,'2026-10-27','with_manager',1380000,18,'15 Days','90 Days','Ex- Our Works, Ghaziabad and Taxes, Packing & Freight Extra.','30% advance & Balance against P.I.','18% Extra',$3,
               'manager_whatsapp','2026-10-27 12:00:00+05',5,'whatsapp','P.R. Sinha','+91-8851561043','Khatema Fibres Ltd.',
               'Made by Mohit outside the app. Given to P.R. Sinha on WhatsApp; NOT sent to the client. Mfg: M.S. seamless pipe, C I gudgeons, EN-9 journals, dynamic balance as required.')
       RETURNING id`, [NO, ENQ, pdf]))[0].id;
    await db.query("INSERT INTO quote_lines (quote_id, line_no, roll_id, description, qty, unit_price) VALUES ($1,1,$2,$3,1,1380000)", [id, roll?.id ?? null, desc]);
    await db.query("UPDATE enquiries SET stage='quoted' WHERE id=$1 AND stage='enquiry'", [ENQ]);
    if (roll) await db.query("UPDATE enquiry_rolls SET sleeve=COALESCE(NULLIF(sleeve,''),'H-2352 A'), bearing_centre=COALESCE(bearing_centre,4650) WHERE id=$1", [roll.id]);
    await db.query("INSERT INTO activity (enquiry_id, action, detail) VALUES ($1,'Quotation recorded (made outside the app)',$2)", [ENQ, `${NO} · ₹13,80,000 each · given to P R Sinha on WhatsApp on 27.10.2026, not sent to the client`]);
    await db.query("COMMIT");
    fs.writeFileSync("../data/khatema-m075-undo-2026-10-29.json", JSON.stringify({ quote_id: id, enquiry_id: ENQ }));
    console.log("recorded quote", id, NO, "on enquiry", ENQ, "roll", roll?.id);
  } catch (e) { await db.query("ROLLBACK"); console.log("FAILED", String((e as Error).message)); }
  process.exit(0);
})();
