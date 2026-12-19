// READ-ONLY
// @ts-nocheck
import { getDb } from "../src/lib/db";
(async () => {
  const db = await getDb(); const q = async (s, p = []) => (await db.query(s, p)).rows;
  console.log("CLIENT", JSON.stringify(await q("SELECT id,name,gst_no,address,city,state,tally_units,market_type FROM clients WHERE id=283")));
  console.log("ADDR", JSON.stringify(await q("SELECT * FROM client_addresses WHERE client_id=283")));
  console.log("CONTACTS", JSON.stringify(await q("SELECT name,email,phone FROM contacts WHERE client_id=283")));
  console.log("COUNTS", JSON.stringify(await q("SELECT (SELECT count(*) FROM enquiries WHERE client_id=283)::int enq, (SELECT count(*) FROM invoices i JOIN enquiries e ON e.id=i.enquiry_id WHERE e.client_id=283)::int inv, (SELECT count(*) FROM emails WHERE client_id=283)::int mails, (SELECT count(*) FROM documents WHERE client_id=283)::int docs")));
  console.log("EMAIL cols", (await q("SELECT column_name FROM information_schema.columns WHERE table_name='emails'")).map((r) => r.column_name).join(","));
  console.log("DOCS", JSON.stringify(await q("SELECT kind,name,left(url,70) u FROM documents WHERE client_id=283 LIMIT 6")));
  console.log("Tally invoices", JSON.stringify(await q("SELECT i.invoice_no, i.invoice_date::text, i.amount, i.place_of_supply, i.interstate FROM invoices i JOIN enquiries e ON e.id=i.enquiry_id WHERE e.client_id=283 LIMIT 5")));
  console.log("Any GST-looking text in mails:", JSON.stringify(await q("SELECT sent_at::date::text d, left(subject,50) s FROM emails WHERE client_id=283 ORDER BY sent_at LIMIT 5")));
  process.exit(0);
})();
