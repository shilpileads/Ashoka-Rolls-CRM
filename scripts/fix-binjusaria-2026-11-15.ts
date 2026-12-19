// Binjusaria Papers: (1) shows the two enquiries' POs side by side; (2) sets enquiry 3791 from "Invoiced" to "PO received" (it has a PO, no PI and no invoice). Stop the app first. APPLY=1 writes the stage fix.
// @ts-nocheck
import fs from "fs";
import { getDb } from "../src/lib/db";
(async () => {
  const db = await getDb(); const q = async (s: string, p: any[] = []) => (await db.query(s, p)).rows;
  for (const id of [3757, 3791]) {
    const e = (await q("SELECT e.id, e.enquiry_date::text d, e.status, e.stage, e.enquiry_type t, e.subject, e.source, c.name client FROM enquiries e JOIN clients c ON c.id=e.client_id WHERE e.id=$1", [id]))[0];
    console.log("=== enquiry", id, JSON.stringify(e));
    console.log("  POs:", JSON.stringify(await q("SELECT id, po_no, po_date::text d, value::float8 v, received_via, pdf_url FROM purchase_orders WHERE enquiry_id=$1", [id])));
    console.log("  quotes:", JSON.stringify(await q("SELECT quote_no, revision, status, subtotal::float8 s FROM quotes WHERE enquiry_id=$1 AND NOT is_test", [id])), "| PIs:", JSON.stringify(await q("SELECT pi_no, pi_date::text d, amount::float8 a FROM proforma_invoices WHERE enquiry_id=$1", [id])), "| invoices:", (await q("SELECT count(*)::int n FROM invoices WHERE enquiry_id=$1", [id]))[0].n, "| payments:", (await q("SELECT count(*)::int n FROM payments WHERE enquiry_id=$1", [id]))[0].n);
    console.log("  mails:", JSON.stringify(await q("SELECT sent_at::date::text d, direction dir, classification cls FROM emails WHERE enquiry_id=$1 ORDER BY sent_at", [id])));
    console.log("  documents:", JSON.stringify(await q("SELECT kind, left(name,60) name FROM documents WHERE enquiry_id=$1 ORDER BY id LIMIT 8", [id])));
    console.log("  rolls:", JSON.stringify(await q("SELECT roll_type, qty, dia, fl, our_coating FROM enquiry_rolls WHERE enquiry_id=$1 ORDER BY line_no", [id])));
  }
  const pdfs = await q("SELECT p.enquiry_id enq, p.po_no, a.filename, left(regexp_replace(COALESCE(a.text_content,''),'\\\\s+',' ','g'), 420) txt FROM purchase_orders p LEFT JOIN email_attachments a ON a.saved_path = p.pdf_url WHERE p.enquiry_id IN (3757, 3791)");
  console.log("PO file text:", JSON.stringify(pdfs));
  const bad = (await q(`SELECT count(*)::int n FROM enquiries e WHERE e.duplicate_of IS NULL AND e.stage='invoiced' AND NOT EXISTS (SELECT 1 FROM invoices i WHERE i.enquiry_id=e.id)`))[0].n;
  console.log("enquiries in the whole app that say Invoiced but have no invoice recorded:", bad);
  if (process.env.APPLY === "1") {
    const cur = (await q("SELECT stage FROM enquiries WHERE id=3791"))[0];
    if (cur?.stage === "invoiced" && !(await q("SELECT 1 FROM invoices WHERE enquiry_id=3791")).length && !(await q("SELECT 1 FROM proforma_invoices WHERE enquiry_id=3791")).length) {
      await db.query("UPDATE enquiries SET stage='po' WHERE id=3791");
      await db.query("INSERT INTO activity (enquiry_id, action, detail) VALUES (3791,'Stage corrected','Invoiced -> PO received: no invoice or PI is recorded on this enquiry; the stage had been set from a mail the app misread')");
      fs.writeFileSync("C:/AshokaRolls/data/undo-binjusaria-stage-2026-11-15.json", JSON.stringify({ enquiry: 3791, was: "invoiced" }));
      console.log("STAGE FIXED on 3791: invoiced -> po");
    } else console.log("stage left alone:", JSON.stringify(cur));
  }
  process.exit(0);
})();
