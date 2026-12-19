// Removes the draft Revision 1 of KM Papers M076 that was started in the app on 3 Nov (it only copied the original), and records the revised PDF made outside the app as Revision 1.
// @ts-nocheck
import { getDb } from "../src/lib/db";
import fs from "node:fs";
import path from "node:path";
(async () => {
  const db = await getDb();
  const q = async (s: string, p: unknown[] = []) => (await db.query<any>(s, p)).rows;
  const NO = "ARLLP/SSPMPL/2026-27/M076", ENQ = 5644;
  if ((await q("SELECT 1 FROM quotes WHERE enquiry_id=$1 AND revision=1 AND own_pdf", [ENQ])).length) { console.log("already recorded"); process.exit(0); }
  const src = "C:/Users/shilp/Downloads/KM Papers - Revised Quotation for New Felt and Press Rolls - ARLLP-SSPMPL-2026-27-M076 - 29.10.2026.pdf";
  const dest = path.resolve(process.cwd(), "..", "data", "attachments", "manager", "KM Papers - Revised Quotation for New Felt and Press Rolls - ARLLP-SSPMPL-2026-27-M076 - R1.pdf");
  fs.copyFileSync(src, dest);
  const undo: any = {};
  await db.query("BEGIN");
  try {
    const draft = (await q("SELECT * FROM quotes WHERE enquiry_id=$1 AND revision=1 AND status='draft' AND NOT own_pdf", [ENQ]))[0];
    if (draft) {
      undo.deletedDraft = draft;
      undo.deletedLines = await q("SELECT * FROM quote_lines WHERE quote_id=$1", [draft.id]);
      await db.query("DELETE FROM quote_lines WHERE quote_id=$1", [draft.id]);
      await db.query("DELETE FROM quotes WHERE id=$1", [draft.id]);
    }
    const orig = (await q("SELECT id, unit_id FROM quotes WHERE enquiry_id=$1 AND revision=0 AND quote_no=$2", [ENQ, NO]))[0];
    const rolls = (await q("SELECT id, line_no FROM enquiry_rolls WHERE enquiry_id=$1 ORDER BY line_no", [ENQ]));
    const pipe = [[335, 299, 18], [335, 299, 18], [1460, 1220, 120], [1210, 990, 110]];
    for (let i = 0; i < rolls.length && i < 4; i++)
      await db.query("UPDATE enquiry_rolls SET shell_od=$2, id_mm=$3, shell_thk=$4 WHERE id=$1", [rolls[i].id, pipe[i][0], pipe[i][1], pipe[i][2]]);
    const lines = [
      ["New Felt Roll With Ash Nite Rubber Coating", "Dia 375 X 4500", "22318K", 4950, 169000, pipe[0]],
      ["New Felt Roll With Ash Black Rubber Coating", "Dia 375 X 4500", "22318K", 4950, 184000, pipe[1]],
      ["New Press Roll With PU Coating", "Dia 1500 X 4400", "23296K", 5200, 6300000, pipe[2]],
      ["New Press Roll (BDR) With Ash Tech Press BD Rubber Coating", "Dia 1250 X 4400", "23284K", 5200, 3380000, pipe[3]],
    ] as const;
    const total = lines.reduce((a, l) => a + l[4], 0);
    const qid = (await q(`INSERT INTO quotes (quote_no, enquiry_id, revision, quote_date, status, subtotal, gst_pct, validity, delivery, rate_terms, payment_terms, gst_terms, pdf_url, own_pdf, attn, unit_id,
          revision_reason, handed_at, handed_to, handed_via, sales_name, sales_phone, bill_to_name, bill_to_place, internal_notes)
        VALUES ($1,$2,1,'2026-10-29','approved',$3,18,'15 Days','At earliest','Ex- Our Works, Ghaziabad and Taxes, Packing & Freight Extra.','50% advance & Balance against P.I.','18% Extra',$4,true,'Mr. Akshat Middha',$5,
          'Pipe size (OD / ID) and shell thickness added for every roll. Prices and terms unchanged.', now(), 5, 'whatsapp','P.R. Sinha','+91-8851561043','KM Papers','Rudrapur',
          'Revised quotation made outside the app on 03.11.2026 (same number M076, same date). Whether it was mailed to the client is not recorded yet.') RETURNING id`, [NO, ENQ, total, dest, orig?.unit_id ?? 2]))[0].id;
    undo.revision = qid;
    for (let i = 0; i < lines.length; i++) {
      const l = lines[i];
      const d = `${l[0]}\nComplete to Size : ${l[1]} mm FL.\nBearing No : ${l[2]}\nBearing center : ${l[3]}mm.\nPipe Size : OD ${l[5][0]}mm, ID ${l[5][1]}mm\nShell Thickness : ${l[5][2]}mm.`;
      await db.query("INSERT INTO quote_lines (quote_id, line_no, roll_id, description, qty, unit_price) VALUES ($1,$2,$3,$4,1,$5)", [qid, i + 1, rolls[i]?.id ?? null, d, l[4]]);
    }
    if (orig) await db.query("UPDATE quotes SET status='superseded' WHERE id=$1 AND status<>'superseded'", [orig.id]);
    await db.query("INSERT INTO documents (enquiry_id, client_id, kind, name, url) SELECT $1, client_id, 'quotation', $2, $3 FROM enquiries WHERE id=$1", [ENQ, path.basename(dest), "file:///" + dest.split(path.sep).join("/")]);
    await db.query("INSERT INTO activity (enquiry_id, action, detail) VALUES ($1,'Revision 1 recorded (made outside the app)',$2)", [ENQ, `${NO} R1 · pipe size (OD/ID) and shell thickness added to all 4 rolls · prices unchanged · with P R Sinha`]);
    await db.query("COMMIT");
    fs.writeFileSync("../data/km-m076-rev1-undo-2026-11-03.json", JSON.stringify(undo));
    console.log("done: revision", qid, "draft deleted:", !!draft);
  } catch (err) { await db.query("ROLLBACK"); console.log("FAILED", String((err as Error).message)); }
  process.exit(0);
})();
