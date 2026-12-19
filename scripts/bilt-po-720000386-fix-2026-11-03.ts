// BILT PO 720000386 (30.10.2026, Sheeter press roll recovering with worm, Dia 230 x 1800, 20 mm, Rs 35,000 + GST = 41,300) came in by mail on 3 Nov.
// It was filed on enquiry 5710 (M078, the dryer felt guide roll) with the logo picture as its copy. It belongs to enquiry 4819 / quotation M074 Rev 1 (id 1585), copy = the PDF.
// @ts-nocheck
import { getDb } from "../src/lib/db";
import fs from "node:fs";
(async () => {
  const db = await getDb();
  const q = async (s: string, p: unknown[] = []) => (await db.query<any>(s, p)).rows;
  const po = (await q("SELECT * FROM purchase_orders WHERE id=1553"))[0];
  if (!po) { console.log("PO row not found"); process.exit(1); }
  if (po.enquiry_id === 4819) { console.log("already fixed"); process.exit(0); }
  const MID = "mid:PN3P287MB11067359029D79F2BA744154BD692@PN3P287MB1106.INDP287.PROD.OUTLOOK.COM";
  const undo: any = { po, e5710: (await q("SELECT status, stage FROM enquiries WHERE id=5710"))[0], e4819: (await q("SELECT status, stage FROM enquiries WHERE id=4819"))[0],
    mail: (await q("SELECT enquiry_id FROM emails WHERE gmail_msg_id=$1", [MID]))[0], docs: await q("SELECT id, enquiry_id FROM documents WHERE gmail_msg_id=$1", [MID]), activity: await q("SELECT id FROM activity WHERE enquiry_id=5710 AND action='PO received (from email)'") };
  const pdf = (await q("SELECT saved_path FROM email_attachments WHERE email_key=$1 AND lower(filename) LIKE '%.pdf'", [MID]))[0]?.saved_path;
  if (!pdf) { console.log("pdf attachment not found"); process.exit(1); }
  await db.query("BEGIN");
  try {
    await db.query("UPDATE purchase_orders SET enquiry_id=4819, quote_id=1585, pdf_url=$1, received_via='email' WHERE id=1553", [pdf]);
    await db.query("UPDATE emails SET enquiry_id=4819 WHERE gmail_msg_id=$1", [MID]);
    await db.query("UPDATE documents SET enquiry_id=4819, kind='po' WHERE gmail_msg_id=$1", [MID]);
    await db.query("UPDATE activity SET enquiry_id=4819, detail='720000386 · Sheeter press roll recovering with worm, Dia 230 x 1800, Rs 41,300 incl. GST' WHERE enquiry_id=5710 AND action='PO received (from email)'");
    await db.query("UPDATE enquiries SET status='won', stage='po' WHERE id=4819");
    await db.query("UPDATE enquiries SET status='open', stage='quoted' WHERE id=5710 AND status='won' AND stage='po'");
    await db.query("INSERT INTO activity (enquiry_id, action, detail) VALUES (4819,'PO filed against this enquiry','PO 720000386 was first filed on the dryer felt guide roll enquiry and with the logo picture as its copy; moved here, copy is now the PO PDF.')");
    await db.query("COMMIT");
    fs.writeFileSync("../data/bilt-po-720000386-undo-2026-11-03.json", JSON.stringify(undo));
    console.log("fixed: PO 1553 -> enquiry 4819, quote 1585, copy", pdf);
  } catch (e) { await db.query("ROLLBACK"); console.log("FAILED", String(e.message)); }
  process.exit(0);
})();
