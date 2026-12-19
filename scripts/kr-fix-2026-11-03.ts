// K. R. Pulp & Papers: one job (gate passes R1110926681 / R1110926682 of 11.09.2026, 12 rollers, RFQ 24.09, quotation M072, PI ARL/2026-27/13) was split over enquiries 813 and 1673.
// Everything goes onto 1673; 813 is hidden as its duplicate; the challan job card is linked; the fake "invoice" (our 8 Oct status mail) is removed; the PI is marked with the manager.
// @ts-nocheck
import { getDb } from "../src/lib/db";
import fs from "node:fs";
(async () => {
  const db = await getDb();
  const q = async (s: string, p: unknown[] = []) => (await db.query<any>(s, p)).rows;
  const KEEP = 1673, OLD = 813;
  if ((await q("SELECT duplicate_of FROM enquiries WHERE id=$1", [OLD]))[0]?.duplicate_of === KEEP) { console.log("already merged"); process.exit(0); }
  const undo: any = {};
  await db.query("BEGIN");
  try {
    undo.oldEnquiry = (await q("SELECT id, status, stage, duplicate_of FROM enquiries WHERE id=$1", [OLD]))[0];
    undo.emails = (await q("SELECT gmail_msg_id, classification FROM emails WHERE enquiry_id=$1", [OLD]));
    undo.documents = (await q("SELECT id FROM documents WHERE enquiry_id=$1", [OLD])).map((r: any) => r.id);
    undo.activity = (await q("SELECT id FROM activity WHERE enquiry_id=$1", [OLD])).map((r: any) => r.id);
    undo.contacts = await q("SELECT contact_id, role FROM enquiry_contacts WHERE enquiry_id=$1", [OLD]);
    undo.invoices = await q("SELECT * FROM invoices WHERE enquiry_id=$1", [OLD]);
    undo.jobcard = (await q("SELECT id, enquiry_id, challan_in_no FROM jobcards WHERE id=2865"))[0];
    undo.keepEnquiry = (await q("SELECT status, stage, with_mgr FROM enquiries WHERE id=$1", [KEEP]))[0];

    // 1. mails, documents, people, history -> the one enquiry
    await db.query("UPDATE emails SET enquiry_id=$2 WHERE enquiry_id=$1", [OLD, KEEP]);
    await db.query("UPDATE documents SET enquiry_id=$2 WHERE enquiry_id=$1", [OLD, KEEP]);
    await db.query("INSERT INTO enquiry_contacts (enquiry_id, contact_id, role) SELECT $2, contact_id, role FROM enquiry_contacts WHERE enquiry_id=$1 ON CONFLICT DO NOTHING", [OLD, KEEP]);
    await db.query("UPDATE activity SET enquiry_id=$2 WHERE enquiry_id=$1", [OLD, KEEP]);
    // 2. the status mail of 8 Oct was read as an invoice: it was a follow-up
    await db.query("UPDATE emails SET classification='followup' WHERE enquiry_id=$1 AND direction='out' AND classification='invoice' AND sent_at::date='2026-10-08'", [KEEP]);
    // 3. the empty invoice record that mail created
    await db.query("DELETE FROM payments WHERE enquiry_id=$1", [OLD]);
    await db.query("DELETE FROM invoices WHERE enquiry_id=$1 AND invoice_no IS NULL AND amount IS NULL", [OLD]);
    // 4. the challan job card (12 rollers) belongs to this job
    await db.query("UPDATE jobcards SET enquiry_id=$1, challan_in_no='R1110926681 & R1110926682' WHERE id=2865", [KEEP]);
    // 5. status: a PI is not an order; the quotation and the PI are with the manager
    await db.query("UPDATE enquiries SET status='open', stage='quoted', with_mgr=true WHERE id=$1", [KEEP]);
    await db.query("UPDATE proforma_invoices SET handed_at=COALESCE(handed_at,'2026-11-02 18:00:00+05') WHERE enquiry_id=$1 AND sent_via IS NULL", [KEEP]);
    // 6. the old enquiry is hidden as a duplicate
    await db.query("UPDATE enquiries SET duplicate_of=$2, status='open', stage='enquiry' WHERE id=$1", [OLD, KEEP]);
    await db.query("INSERT INTO activity (enquiry_id, action, detail) VALUES ($1,'Enquiry records merged',$2)", [KEEP,
      "Enquiry 813 (11 Sept, gate passes R1110926681 / R1110926682, 12 rollers) is the same job as this one. Its mails and documents moved here; the challan job card is linked; the empty invoice created from our 8 Oct status mail was removed. No PO has been received (the client asked for the quotation first)."]);
    await db.query("COMMIT");
    fs.writeFileSync("../data/kr-fix-undo-2026-11-03.json", JSON.stringify(undo));
    console.log("merged 813 into 1673;", undo.emails.length, "mails,", undo.documents.length, "documents moved; invoices removed:", undo.invoices.length);
  } catch (e) { await db.query("ROLLBACK"); console.log("FAILED", String(e.message)); }
  process.exit(0);
})();
