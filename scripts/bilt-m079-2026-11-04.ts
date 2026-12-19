// Removes the unsaved draft enquiry 5908 (BILT lump breaker rolls) made in the desk, and records the real quotation M079 (made outside the app, 03.11.2026) on a clean enquiry, marked sent by email.
// Undo data: data/bilt-m079-undo-2026-11-04.json (the deleted rows); full DB backup: data/backups/pgdata-2026-11-04-before-m079
// @ts-nocheck
import { getDb } from "../src/lib/db";
import fs from "node:fs";
import path from "node:path";
(async () => {
  const db = await getDb(); const q = async (s, p = []) => (await db.query(s, p)).rows;
  const NO = "ARLLP/SSPMPL/2026-27/M079", OLD = 5908, CLIENT = 475;
  if ((await q("SELECT 1 FROM quotes WHERE quote_no=$1", [NO])).length) { console.log("already recorded"); process.exit(0); }
  const pdf = path.resolve(process.cwd(), "..", "data", "attachments", "manager", "Ballarpur Industries Ltd - Quotation for Re-Coating of Lump Breaker Rollers - ARLLP-SSPMPL-2026-27-M079.pdf");
  if (!fs.existsSync(pdf)) { console.log("pdf missing"); process.exit(1); }
  const old = (await q("SELECT * FROM enquiries WHERE id=$1", [OLD]))[0];
  if (!old || old.client_id !== CLIENT) { console.log("old enquiry not as expected"); process.exit(1); }
  const tabs = (await q("SELECT table_name FROM information_schema.columns WHERE column_name='enquiry_id' AND table_schema='public'")).map((r) => r.table_name);
  const undo: any = { enquiry: old, tables: {} };
  await db.query("BEGIN");
  try {
    for (const t of tabs) {
      if (t === "enquiries") continue;
      const rows = await q(`SELECT * FROM ${t} WHERE enquiry_id=$1`, [OLD]);
      if (!rows.length) continue;
      undo.tables[t] = rows;
      if (t === "emails") await db.query("UPDATE emails SET enquiry_id=NULL WHERE enquiry_id=$1", [OLD]);
      else await db.query(`DELETE FROM ${t} WHERE enquiry_id=$1`, [OLD]);
    }
    undo.desk_links = await q("SELECT * FROM desk_links WHERE enquiry_id=$1", [OLD]);
    await db.query("DELETE FROM desk_links WHERE enquiry_id=$1", [OLD]);
    await db.query("DELETE FROM enquiries WHERE id=$1", [OLD]);
    const e = (await q(`INSERT INTO enquiries (enquiry_no, ref, client_id, enquiry_date, received_at, source, enquiry_type, subject, sales_manager_id, stage, status)
      VALUES ($1,$2,$3,'2026-11-03','2026-11-03',$4,$5,'Lump Breaker Rolls (Dia 508 x 3562, Dia 505 x 2720)',$6,'quoted','open') RETURNING id`,
      [old.enquiry_no, old.ref, CLIENT, old.source, old.enquiry_type, old.sales_manager_id]))[0].id;
    const mk = async (n, dia, fl) => (await q(`INSERT INTO enquiry_rolls (enquiry_id, line_no, roll_type, qty, dia, fl, our_coating) VALUES ($1,$2,'Lump Breaker Roll',1,$3,$4,'Ash-Softex LB') RETURNING id`, [e, n, dia, fl]))[0].id;
    const r1 = await mk(1, 508, 3562), r2 = await mk(2, 505, 2720);
    const qid = (await q(`INSERT INTO quotes (quote_no, enquiry_id, revision, quote_date, status, subtotal, gst_pct, validity, delivery, rate_terms, payment_terms, gst_terms, pdf_url, own_pdf,
        sent_at, sent_via, emailed_at, handed_to, sales_name, sales_phone, bill_to_name, bill_to_place, internal_notes)
      VALUES ($1,$2,0,'2026-11-03','sent',477464,18,'15 Days','At earliest','Ex- Our Works, Ghaziabad and Taxes, Packing & Freight Extra.','100% against P.I.','18% Extra',$3,true,
        now(),'email',now(),$4,'P.R. Sinha','+91-8851561043','Ballarpur Industries Limited','Yamunanagar',
        'Made outside the app, dated 03.11.2026. Marked sent to the client on 04.11.2026 (being mailed by the user; the mail will attach itself when mail sync picks it up).') RETURNING id`,
      [NO, e, pdf, old.sales_manager_id]))[0].id;
    await db.query("INSERT INTO quote_lines (quote_id, line_no, roll_id, description, qty, unit_price) VALUES ($1,1,$2,$3,1,271424),($1,2,$4,$5,1,206040)", [qid, r1,
      "Ash-Softex LB Coating Lump Breaker Roll\nComplete to Size : Dia 508 X 3562 mm FL.\n(@ Rs. 15.00/- Per Sq. Cm)", r2,
      "Ash-Softex LB Coating Lump Breaker Roll\nComplete to Size : Dia 505 X 2720 mm FL.\n(@ Rs. 15.00/- Per Sq. Cm)"]);
    await db.query("INSERT INTO documents (enquiry_id, client_id, kind, name, url) VALUES ($1,$2,'quote_pdf',$3,$4)", [e, CLIENT, path.basename(pdf), "file:///" + pdf.split(String.fromCharCode(92)).join("/")]).catch(() => {});
    await db.query("INSERT INTO activity (enquiry_id, action, detail) VALUES ($1,'Enquiry recorded',$2),($1,'Quotation recorded (made outside the app) and marked sent by email',$3)", [e, "2 lump breaker rolls: Dia 508 x 3562 and Dia 505 x 2720 (told to sales manager)", `${NO} - Rs 4,77,464 ex GST - 03.11.2026`]);
    await db.query("COMMIT");
    undo.newEnquiry = e; undo.newQuote = qid;
    fs.writeFileSync("../data/bilt-m079-undo-2026-11-04.json", JSON.stringify(undo));
    console.log("done: old", OLD, "deleted (", Object.keys(undo.tables).join(","), "); new enquiry", e, old.ref, "quote", qid);
  } catch (err) { await db.query("ROLLBACK"); console.log("FAILED", String(err.message)); }
  process.exit(0);
})();
