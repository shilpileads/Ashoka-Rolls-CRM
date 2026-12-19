// K. R. Pulp & Papers PI ARL/2026-27/13: replaces the first version (3,68,044 + GST) with the final one (3,89,641 + GST = 4,59,777) on the same PI record.
// @ts-nocheck
import { getDb } from "../src/lib/db";
import fs from "node:fs";
import path from "node:path";
(async () => {
  const db = await getDb();
  const q = async (s: string, p: unknown[] = []) => (await db.query<any>(s, p)).rows;
  const pi = (await q("SELECT id, amount, pdf_url FROM proforma_invoices WHERE pi_no='ARL/2026-27/13' ORDER BY id LIMIT 1"))[0];
  if (!pi) { console.log("PI record not found"); process.exit(1); }
  if (Math.round(pi.amount) === 459777) { console.log("already the final version"); process.exit(0); }
  const src = "C:/Users/shilp/Downloads/K.R. Pulp & Papers Ltd - Pro-Forma Invoice ARL-2026-27-13 - 02.11.2026.pdf";
  const dest = path.resolve(process.cwd(), "..", "data", "attachments", "manager", "K R Pulp & Papers Ltd - Pro-Forma Invoice ARL-2026-27-13 - FINAL.pdf");
  fs.copyFileSync(src, dest);
  await db.query("BEGIN");
  try {
    await db.query("UPDATE proforma_invoices SET amount=459777, pdf_url=$2 WHERE id=$1", [pi.id, dest]);
    const enq = (await q("SELECT enquiry_id FROM proforma_invoices WHERE id=$1", [pi.id]))[0].enquiry_id;
    await db.query("UPDATE documents SET name=$2, url=$3 WHERE enquiry_id=$1 AND kind='pi' AND name LIKE '%Pro-Forma Invoice ARL-2026-27-13%'", [enq, path.basename(dest), "file:///" + dest.split(path.sep).join("/")]);
    await db.query("INSERT INTO activity (enquiry_id, action, detail) VALUES ($1,'Pro-forma invoice replaced with the final version',$2)", [enq, "PI ARL/2026-27/13 · final: ₹3,89,641 + 18% GST (35,068 + 35,068) = ₹4,59,777 · was ₹3,68,044 + GST = ₹4,34,292 (coating Rs 1.7, lock nuts 2 x Rs 700 each roller, tambour journal change 2 x Rs 17,000) · still with the manager, not sent to the client"]);
    await db.query("COMMIT");
    fs.writeFileSync("../data/kr-pi-13-final-undo-2026-11-03.json", JSON.stringify({ pi: pi.id, oldAmount: pi.amount, oldPdf: pi.pdf_url }));
    console.log("updated PI", pi.id, "enquiry", enq);
  } catch (err) { await db.query("ROLLBACK"); console.log("FAILED", String((err as Error).message)); }
  process.exit(0);
})();
