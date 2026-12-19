// The enquiry the person created from the Andritz RFQ mail (id 6271) was filed on the catch-all "Unsorted contacts (from emails)". It is moved to a new LEAD company "ANDRITZ Metals" with the sender as its contact.
// Undo: data/undo-andritz-2026-11-09.json (the old client/contact values). Stop the app first.
// @ts-nocheck
import fs from "fs";
import { getDb } from "../src/lib/db";
(async () => {
  const db = await getDb();
  const e = (await db.query(`SELECT id, client_id, contact_id FROM enquiries WHERE id=6271`)).rows[0];
  if (!e) { console.log("enquiry 6271 not found"); process.exit(1); }
  const old = (await db.query(`SELECT id, name FROM clients WHERE id=$1`, [e.client_id])).rows[0];
  if (!/unsorted contacts/i.test(old?.name ?? "")) { console.log("6271 is not on 'Unsorted contacts' any more:", old?.name, "- nothing changed"); process.exit(0); }
  const mails = (await db.query(`SELECT gmail_msg_id, client_id FROM emails WHERE enquiry_id=6271`)).rows;
  fs.writeFileSync("C:/AshokaRolls/data/undo-andritz-2026-11-09.json", JSON.stringify({ enquiry: e, old_client: old, mails }));
  let cid = (await db.query(`SELECT id FROM clients WHERE lower(name)='andritz metals' LIMIT 1`)).rows[0]?.id;
  if (!cid) cid = (await db.query(`INSERT INTO clients (name, customer_type) VALUES ('ANDRITZ Metals','New Prospect') RETURNING id`)).rows[0].id;
  let ct = (await db.query(`SELECT id FROM contacts WHERE client_id=$1 AND lower(email)='ogulcan.meydan@andritz.com'`, [cid])).rows[0]?.id;
  if (!ct) ct = (await db.query(`INSERT INTO contacts (client_id, name, email, is_primary) VALUES ($1,'Ogulcan Meydan','ogulcan.meydan@andritz.com',true) RETURNING id`, [cid])).rows[0].id;
  await db.query(`UPDATE enquiries SET client_id=$2, contact_id=$3 WHERE id=$1`, [6271, cid, ct]);
  await db.query(`UPDATE emails SET client_id=$2 WHERE enquiry_id=$1`, [6271, cid]);
  await db.query(`INSERT INTO activity (enquiry_id, action, detail) VALUES (6271,'Company corrected','Unsorted contacts -> ANDRITZ Metals (lead)')`);
  console.log("enquiry 6271 is now on ANDRITZ Metals (client", cid, ", contact", ct, ")");
  process.exit(0);
})();
