// K R Pulp M072 enquiry (id 1673): there was no enquiry mail (the quotation was made internally, never sent by mail).
//  - marked "no enquiry on file" (the quotation is the start of the journey)
//  - the 24 Sept "Request for quotation" mail (and the manager's forward of it) are taken off this enquiry: they were linked only because the sender matched
//  - the challan copy (saved as an "invoice" document) becomes a challan document
// Undo: data/undo-kr-row-2026-11-10.json. Stop the app first.
// @ts-nocheck
import fs from "fs";
import { getDb } from "../src/lib/db";
(async () => {
  const db = await getDb();
  const e = (await db.query("SELECT id, no_enquiry_on_file, source FROM enquiries WHERE id=1673")).rows[0];
  const mails = (await db.query("SELECT gmail_msg_id, enquiry_id, matched_by FROM emails WHERE enquiry_id=1673 AND sent_at::date = '2026-09-24'")).rows;
  const doc = (await db.query("SELECT id, kind FROM documents WHERE id=1587 AND enquiry_id=1673")).rows[0];
  if (!e) { console.log("enquiry not found"); process.exit(1); }
  fs.writeFileSync("C:/AshokaRolls/data/undo-kr-row-2026-11-10.json", JSON.stringify({ e, mails, doc }));
  await db.transaction(async (tx) => {
    await tx.query("UPDATE enquiries SET no_enquiry_on_file=true, source='No enquiry received (quote sent)' WHERE id=1673");
    await tx.query("UPDATE emails SET enquiry_id=NULL, matched_by='guess removed' WHERE enquiry_id=1673 AND sent_at::date = '2026-09-24'");
    if (doc) await tx.query("UPDATE documents SET kind='challan' WHERE id=1587");
    await tx.query("INSERT INTO activity (enquiry_id, action, detail) VALUES (1673,'Row corrected','No enquiry mail on file: the quotation was made internally. The 24 Sept RFQ mail was taken off (sender match only). Challan copy filed as a challan.')");
  });
  console.log("done", JSON.stringify({ unlinked: mails.length, challanDoc: !!doc }));
  process.exit(0);
})();
