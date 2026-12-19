// Links the two KR Pulp POs (4230009156 and 4230009157) to quotation M072. Together they equal the final proforma ARL/2026-27/13 (Rs 3,89,641 ex GST). Undo: data/undo-kr-po-links-2026-11-09.json. Stop the app first.
// @ts-nocheck
import fs from "fs";
import { getDb } from "../src/lib/db";
(async () => {
  const db = await getDb();
  const q = (await db.query(`SELECT id, quote_no FROM quotes WHERE enquiry_id=1673 AND quote_no ILIKE '%M072' AND NOT is_test ORDER BY revision DESC, id DESC LIMIT 1`)).rows[0];
  if (!q) { console.log("M072 not found on the enquiry"); process.exit(1); }
  const pos = (await db.query(`SELECT id, po_no, quote_id, notes FROM purchase_orders WHERE enquiry_id=1673 AND po_no IN ('4230009156','4230009157')`)).rows;
  fs.writeFileSync("C:/AshokaRolls/data/undo-kr-po-links-2026-11-09.json", JSON.stringify(pos));
  const note = "One order split by the customer into two POs: together Rs 3,89,641 ex GST, equal to the final proforma ARL/2026-27/13.";
  await db.query(`UPDATE purchase_orders SET quote_id=$1, notes=COALESCE(NULLIF(notes,'') || ' | ', '') || $2 WHERE id = ANY($3::int[])`, [q.id, note, pos.map((p) => p.id)]);
  await db.query(`INSERT INTO activity (enquiry_id, action, detail) VALUES (1673, 'POs linked to quotation', $1)`, ["4230009156 + 4230009157 -> " + q.quote_no.split("/").pop() + ": " + note]);
  console.log("linked", pos.length, "POs to", q.quote_no, "(quote id", q.id + ")");
  process.exit(0);
})();
