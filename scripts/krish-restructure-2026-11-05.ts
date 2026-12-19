// Krishnanchal (client 373): one row per order.
//  1. Drive-copy placeholder POs that duplicate a real PO (same mail / same order) are removed: 16, 17, 19, 20, 21.
//  2. Enquiry 579 held POs 669, 1051 and 1109: 1051 and 1109 each get their own enquiry (no quotation sent), with their own mail.
//  3. Each challan is tied to the PO nearest in date (within 10 days), and so to that PO's row.
// Undo data: data/krish-restructure-undo-2026-11-05.json ; backup: data/backups/pgdata-2026-11-05-before-krish-restructure
// @ts-nocheck
import fs from "node:fs";
import { getDb } from "../src/lib/db";
(async () => {
  const db = await getDb(); const q = async (s, p = []) => (await db.query(s, p)).rows;
  const undo: any = { deletedPOs: [], newEnquiries: [], movedPOs: [], movedMails: [], jobcards: [] };
  await db.query("BEGIN");
  try {
    // 1. placeholders (Google Drive copies of POs that already exist as real POs)
    for (const id of [16, 17, 19, 20, 21]) {
      const r = (await q("SELECT * FROM purchase_orders WHERE id=$1", [id]))[0];
      if (r) { undo.deletedPOs.push(r); await db.query("DELETE FROM purchase_orders WHERE id=$1", [id]); }
    }
    // 2. split enquiry 579
    const base = (await q("SELECT * FROM enquiries WHERE id=579"))[0];
    for (const poId of [1387, 1618]) {
      const po = (await q("SELECT * FROM purchase_orders WHERE id=$1 AND enquiry_id=579", [poId]))[0];
      if (!po) continue;
      const e = (await q(`INSERT INTO enquiries (enquiry_no, client_id, contact_id, enquiry_date, received_at, source, enquiry_type, subject, sales_manager_id, stage, status)
                          VALUES ($1,$2,$3,$4::date,$4::date,$5,'jobwork',$6,$7,'po','won') RETURNING id`,
        ["PO/" + poId, base.client_id, base.contact_id, po.po_date, base.source, `Job work PO ${po.po_no}`, base.sales_manager_id]))[0].id;
      undo.newEnquiries.push(e);
      await db.query("UPDATE purchase_orders SET enquiry_id=$2 WHERE id=$1", [poId, e]); undo.movedPOs.push({ id: poId, from: 579, to: e });
      const mails = await q("SELECT gmail_msg_id FROM emails WHERE client_id=373 AND enquiry_id=579 AND classification='po' AND sent_at::date = $1::date", [po.po_date]);
      for (const m of mails) { await db.query("UPDATE emails SET enquiry_id=$2 WHERE gmail_msg_id=$1", [m.gmail_msg_id, e]); await db.query("UPDATE documents SET enquiry_id=$2 WHERE gmail_msg_id=$1", [m.gmail_msg_id, e]); undo.movedMails.push({ id: m.gmail_msg_id, from: 579, to: e }); }
      await db.query("INSERT INTO activity (enquiry_id, action, detail) VALUES ($1,'Own row: PO received, no quotation sent',$2)", [e, `PO ${po.po_no} (was filed with other orders)`]);
    }
    // 3. challans to the nearest PO (within 10 days)
    const pos = await q("SELECT po.id, po.po_date::text d, po.enquiry_id FROM purchase_orders po JOIN enquiries e ON e.id=po.enquiry_id WHERE e.client_id=373 AND po.po_date IS NOT NULL");
    const jobs = await q("SELECT id, challan_in_date::text d, po_id, enquiry_id FROM jobcards WHERE client_id=373 AND challan_in_date >= '2026-01-01'");
    const DAY = 86400000;
    for (const j of jobs) {
      let best: any = null, bd = 1e12;
      for (const p of pos) { const diff = Math.abs(Date.parse(j.d) - Date.parse(p.d)) / DAY; if (diff < bd) { bd = diff; best = p; } }
      if (best && bd <= 10) { undo.jobcards.push({ id: j.id, po_id: j.po_id, enquiry_id: j.enquiry_id }); await db.query("UPDATE jobcards SET po_id=$2, enquiry_id=$3 WHERE id=$1", [j.id, best.id, best.enquiry_id]); }
    }
    await db.query("COMMIT");
    fs.writeFileSync("../data/krish-restructure-undo-2026-11-05.json", JSON.stringify(undo));
    console.log("done: deleted POs", undo.deletedPOs.length, "| new enquiries", undo.newEnquiries, "| mails moved", undo.movedMails.length, "| challans linked", undo.jobcards.length);
    console.log(JSON.stringify(await q("SELECT e.id, e.enquiry_date::text d, e.stage, (SELECT string_agg(po_no,', ') FROM purchase_orders WHERE enquiry_id=e.id) pos, (SELECT count(*) FROM jobcards WHERE enquiry_id=e.id)::int challans, (SELECT count(*) FROM invoices WHERE enquiry_id=e.id)::int invs FROM enquiries e WHERE e.client_id=373 AND e.id >= 573 AND e.id <= 579 OR e.id = ANY($1::int[]) ORDER BY e.id", [undo.newEnquiries])));
  } catch (e) { await db.query("ROLLBACK"); console.log("FAILED", String(e.message)); }
  process.exit(0);
})();
