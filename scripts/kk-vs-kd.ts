// Read-only: are KAILASH KRAFT PAPER LLP (112) and KAILASHIDEVI PULPS AND PAPER PRODUCTS (113) the same company?
// @ts-nocheck
import { getDb } from "../src/lib/db";
(async () => {
  const db = await getDb(); const q = async (s, p = []) => (await db.query(s, p)).rows;
  console.log("CLIENTS", await q("SELECT id,name,client_code,gst_no,address,city,state,industry,customer_type,in_tally,hidden FROM clients WHERE id IN (112,113)"));
  console.log("ADDR", await q("SELECT client_id,address,city,state,gst_no FROM client_addresses WHERE client_id IN (112,113)"));
  console.log("CONTACTS", await q("SELECT client_id,name,email,phone FROM contacts WHERE client_id IN (112,113)"));
  console.log("ALIASES", await q("SELECT * FROM client_aliases WHERE client_id IN (112,113)"));
  for (const id of [112, 113]) {
    console.log("== client", id);
    console.log(" enquiries", await q("SELECT count(*)::int n, min(enquiry_date)::text a, max(enquiry_date)::text b, string_agg(DISTINCT source, ',') src FROM enquiries WHERE client_id=$1", [id]));
    console.log(" invoices", await q("SELECT i.invoice_no, i.invoice_date::text d, i.amount, i.tally_source FROM invoices i JOIN enquiries e ON e.id=i.enquiry_id WHERE e.client_id=$1 ORDER BY i.invoice_date", [id]));
    console.log(" jobcards", await q("SELECT job_no, challan_in_no, challan_in_date::text d, unit FROM jobcards WHERE client_id=$1", [id]));
  }
  console.log("MAIL domains/mentions", await q("SELECT client_id, direction, left(from_addr,60) f, left(to_addr,60) t, left(subject,70) sub, sent_at::text s FROM emails WHERE lower(from_addr||' '||to_addr||' '||subject) ~ 'kailash' ORDER BY sent_at LIMIT 15"));
  process.exit(0);
})();
