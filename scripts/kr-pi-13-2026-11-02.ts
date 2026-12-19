// Records K. R. Pulp & Papers PI ARL/2026-27/13 (02.11.2026, made outside the app) on enquiry 1673 / quote M072. Given to the manager only, not sent to the client.
// @ts-nocheck
import { getDb } from "../src/lib/db";
import fs from "node:fs";
import path from "node:path";
(async () => {
  const db = await getDb();
  const q = async (s: string, p: unknown[] = []) => (await db.query<any>(s, p)).rows;
  if ((await q("SELECT 1 FROM proforma_invoices WHERE pi_no='ARL/2026-27/13'")).length) { console.log("already recorded"); process.exit(0); }
  const src = "C:/Users/shilp/Downloads/K.R. Pulp  Papers Ltd - Pro-Forma Invoice ARL-2026-27-13 - 02.11.2026.pdf";
  const dest = path.resolve(process.cwd(), "..", "data", "attachments", "manager", "K R Pulp & Papers Ltd - Pro-Forma Invoice ARL-2026-27-13 - 02.11.2026.pdf");
  fs.copyFileSync(src, dest);
  const r = (await q(`INSERT INTO proforma_invoices (enquiry_id, pi_no, pi_date, amount, pdf_url, quote_id, gst_pct, attn, source, bill_to_name)
     VALUES (1673,'ARL/2026-27/13','2026-11-02',434292,$1,628,18,'Mr. Akershit Shukla','outside','K. R. Pulp & Papers Ltd.') RETURNING id`, [dest]))[0].id;
  await db.query("INSERT INTO documents (enquiry_id, client_id, kind, name, url) VALUES (1673,522,'pi',$1,$2)", [path.basename(dest), "file:///" + dest.split(path.sep).join("/")]);
  await db.query("INSERT INTO activity (enquiry_id, action, detail) VALUES (1673,'Pro-forma invoice recorded (made outside the app)',$1)",
    ["PI ARL/2026-27/13 · 02.11.2026 · 12 rollers · ₹3,68,044 + 18% GST = ₹4,34,292 · given to the manager, not yet sent to the client. Prices are lower than quotation M072 (₹4,31,534 incl. the same 9 lines)."]);
  fs.writeFileSync("../data/kr-pi-13-undo-2026-11-02.json", JSON.stringify({ pi: r, file: dest }));
  console.log("recorded PI id", r);
  process.exit(0);
})();
