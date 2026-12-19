// KR Pulp & Papers: the two POs of the 6 Nov mail. The PO saved for the first PDF has the junk number "VERSION"; the second PO (4230009157) was never recorded. Numbers and values are read from the PDFs themselves:
// 4230009156 grand total 13,691.54 incl. 18% GST = 11,603.00 ex GST; 4230009157 grand total 4,46,084.84 incl. GST = 3,78,038.00 ex GST. Undo: data/undo-kr-pos-2026-11-09.json. Stop the app first.
// @ts-nocheck
import fs from "fs";
import { getDb } from "../src/lib/db";
(async () => {
  const db = await getDb();
  const E = 1673;
  const old = (await db.query(`SELECT * FROM purchase_orders WHERE enquiry_id=$1`, [E])).rows;
  const enq = (await db.query(`SELECT id, stage, status FROM enquiries WHERE id=$1`, [E])).rows[0];
  const p2 = (await db.query(`SELECT saved_path FROM email_attachments WHERE id=44871`)).rows[0]?.saved_path;
  fs.writeFileSync("C:/AshokaRolls/data/undo-kr-pos-2026-11-09.json", JSON.stringify({ old_pos: old, enquiry: enq }));
  const bad = old.find((r) => /^version$/i.test(r.po_no ?? "") || !/\d/.test(r.po_no ?? ""));
  if (bad) await db.query(`UPDATE purchase_orders SET po_no='4230009156', value=11603 WHERE id=$1`, [bad.id]);
  const has2 = old.find((r) => r.po_no === "4230009157");
  if (!has2) await db.query(`INSERT INTO purchase_orders (enquiry_id, po_no, po_date, value, pdf_url) VALUES ($1,'4230009157','2026-11-06',378038,$2)`, [E, p2]);
  await db.query(`UPDATE enquiries SET stage='po', status='won' WHERE id=$1 AND stage IN ('enquiry','quoted','revised','pi')`, [E]);
  await db.query(`INSERT INTO activity (enquiry_id, action, detail) VALUES ($1,'PO number corrected','VERSION -> 4230009156 (Rs 11,603 ex GST)'), ($1,'PO recorded (approved from Gmail)','4230009157 (Rs 3,78,038 ex GST)')`, [E]);
  console.log("PO rows now:", JSON.stringify((await db.query(`SELECT po_no, value::float8 FROM purchase_orders WHERE enquiry_id=$1 ORDER BY id`, [E])).rows));
  process.exit(0);
})();
