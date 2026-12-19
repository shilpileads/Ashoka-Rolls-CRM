// Read-only: the three Krishnanchal companies (125, 373, 1907) - same company?
// @ts-nocheck
import { getDb } from "../src/lib/db";
(async () => {
  const db = await getDb(); const q = async (s, p = []) => (await db.query(s, p)).rows;
  console.log("CLIENTS", await q("SELECT id,name,client_code,gst_no,address,city,state,in_tally,hidden,customer_type,created_at::date::text c FROM clients WHERE id IN (125,373,1907)"));
  console.log("ADDR", await q("SELECT client_id,address,city,state,gst_no FROM client_addresses WHERE client_id IN (125,373,1907)"));
  console.log("ALIASES", await q("SELECT * FROM client_aliases WHERE client_id IN (125,373,1907)"));
  console.log("CONTACTS", await q("SELECT client_id,name,email,phone FROM contacts WHERE client_id IN (125,373,1907) AND email !~* '(credflow|ashokaroll|amdllp)' ORDER BY client_id"));
  for (const id of [125, 373, 1907]) {
    console.log("== client", id,
      JSON.stringify(await q(`SELECT (SELECT count(*) FROM enquiries WHERE client_id=$1)::int enq, (SELECT min(enquiry_date)::text FROM enquiries WHERE client_id=$1) first, (SELECT max(enquiry_date)::text FROM enquiries WHERE client_id=$1) last,
        (SELECT count(*) FROM quotes q JOIN enquiries e ON e.id=q.enquiry_id WHERE e.client_id=$1)::int quotes, (SELECT count(*) FROM purchase_orders p JOIN enquiries e ON e.id=p.enquiry_id WHERE e.client_id=$1)::int pos,
        (SELECT count(*) FROM invoices i JOIN enquiries e ON e.id=i.enquiry_id WHERE e.client_id=$1)::int invs, (SELECT count(*) FROM jobcards WHERE client_id=$1)::int jobs, (SELECT count(*) FROM emails WHERE client_id=$1)::int mails,
        (SELECT string_agg(DISTINCT tally_source, ',') FROM invoices i JOIN enquiries e ON e.id=i.enquiry_id WHERE e.client_id=$1) tally`, [id])));
  }
  console.log("MAIL domains", await q("SELECT client_id, split_part(lower(from_addr),'@',2) dom, count(*)::int n FROM emails WHERE client_id IN (125,373,1907) AND direction='in' GROUP BY 1,2 ORDER BY 1,3 DESC LIMIT 12"));
  process.exit(0);
})();
