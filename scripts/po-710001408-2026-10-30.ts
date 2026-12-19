// BILT PO 710001408 (29.10.2026) is for the PM-7 size press top and bottom rolls, Dia 600 x 3180: enquiry 4358, quotation M073 (revised).
// The app had filed it, by mistake, on enquiry 5677 (the press top rollers, M077), with an image of the mail as its file. Moves it, and puts 5677 back to "quoted".
import { getDb } from "../src/lib/db";
import fs from "node:fs";
(async () => {
  const db = await getDb();
  const q = async (sql: string, p: unknown[] = []) => (await db.query<any>(sql, p)).rows;
  const po = (await q("SELECT id, enquiry_id FROM purchase_orders WHERE id=1486 AND po_no='710001408'"))[0];
  if (!po || po.enquiry_id !== 5677) { console.log("PO not where expected", JSON.stringify(po)); process.exit(1); }
  const mail = (await q("SELECT gmail_msg_id FROM emails WHERE lower(from_addr)='purchase@biltpaper.in' AND subject='ASHOKA ROLLS 710001408' LIMIT 1"))[0];
  const pdf = (await q("SELECT saved_path FROM email_attachments WHERE email_key=$1 AND filename ILIKE '%710001408%.pdf' LIMIT 1", [mail.gmail_msg_id]))[0]?.saved_path;
  const undo = { po: po, enquiries: await q("SELECT id, stage, status FROM enquiries WHERE id IN (5677,4358)"), mail: mail.gmail_msg_id, pdf_before: (await q("SELECT pdf_url FROM purchase_orders WHERE id=1486"))[0].pdf_url };
  await db.query("BEGIN");
  try {
    await db.query(`UPDATE purchase_orders SET enquiry_id=4358, quote_id=1128, po_date='2026-10-29', order_type='Recoating', pdf_url=COALESCE($1,pdf_url), received_via='email',
        payment_terms='100% advance', delivery_terms='20 days (need by 17.11.2026); price basis ex party works, freight extra; balancing in our scope; to and fro of rolls in BILT scope',
        notes='BILT Ballarpur, Shree Gopal Unit, Yamunanagar. Buyer Gurbax. PM-7 size press TOP roll and BOTTOM roll, Dia 600 x 3180 mm FL, 1 each at Rs 1,48,824 + IGST 18% (Rs 26,788.32) = Rs 1,75,612.32 each; PO total Rs 3,51,225. Per the PO both rolls: Mod rock rubber, hardness 84-86 Shore D, thickness 17 mm, crowning 10 thou, dynamic balancing at 650 MPM. Based on PR 10000856, 10002419, 10002420.' WHERE id=1486`, [pdf ?? null]);
    await db.query("UPDATE enquiries SET stage='po', status='won' WHERE id=4358");
    await db.query("UPDATE enquiries SET stage='quoted', status='open' WHERE id=5677");
    await db.query("UPDATE emails SET enquiry_id=4358, client_id=475 WHERE gmail_msg_id=$1", [mail.gmail_msg_id]);
    await db.query("UPDATE documents SET enquiry_id=4358 WHERE gmail_msg_id=$1", [mail.gmail_msg_id]);
    await db.query("INSERT INTO activity (enquiry_id, action, detail) VALUES (4358,'PO received (matched to the size press quotation M073)','BILT PO 710001408 dated 29.10.2026, Rs 3,51,225 incl. IGST; 100% advance, 20 days'),(5677,'PO 710001408 moved to enquiry 4358','It was filed here by mistake: it is for the PM-7 size press rolls, not these top rollers')");
    await db.query("COMMIT");
    fs.writeFileSync("../data/po-710001408-undo-2026-10-30.json", JSON.stringify(undo));
    console.log("moved PO 1486 to enquiry 4358, quote 1128; 5677 back to quoted; pdf:", pdf ?? "(not found)");
  } catch (e) { await db.query("ROLLBACK"); console.log("FAILED", String((e as Error).message)); }
  process.exit(0);
})();
