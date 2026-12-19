// @ts-nocheck
import { getDb } from "../src/lib/db";
(async () => {
  const db = await getDb(); const q = async (s, p = []) => (await db.query(s, p)).rows;
  console.log("ENQ", await q("SELECT e.id,e.ref,e.enquiry_no,e.enquiry_date::text d,e.source,e.sales_manager_id,e.client_id,e.contact_id,e.stage,e.status,left(e.subject,60) s,left(e.client_message,80) m,e.created_at::text FROM enquiries e WHERE e.client_id=475 AND e.enquiry_date>='2026-11-01' ORDER BY id"));
  console.log("QUOTES", await q("SELECT id,quote_no,enquiry_id,status,subtotal,is_test,quote_date::text FROM quotes WHERE enquiry_id IN (SELECT id FROM enquiries WHERE client_id=475 AND enquiry_date>='2026-11-01') OR quote_no ILIKE '%M079%'"));
  console.log("LINKS", await q("SELECT * FROM desk_links ORDER BY 1 DESC LIMIT 6"));
  console.log("DESK", await q("SELECT id, left(data::text,0) x FROM desk_docs ORDER BY 1 DESC LIMIT 5").catch(e=>e.message));
  console.log("DOCS", await q("SELECT id,enquiry_id,kind,name,left(url,90) u FROM documents WHERE enquiry_id IN (SELECT id FROM enquiries WHERE client_id=475 AND enquiry_date>='2026-11-03')"));
  console.log("CONTACTS", await q("SELECT id,name,email FROM contacts WHERE client_id=475"));
  console.log("LASTQ", await q("SELECT quote_no FROM quotes ORDER BY id DESC LIMIT 4"));
  process.exit(0);
})();
