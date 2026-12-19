// READ-ONLY
// @ts-nocheck
import { getDb } from "../src/lib/db";
(async () => {
  const db = await getDb(); const q = async (s, p = []) => (await db.query(s, p)).rows;
  for (const id of [602, 1373, 1731, 284, 343]) {
    console.log("#" + id, JSON.stringify(await q("SELECT c.name, c.city, c.state, c.market_type, c.gst_no FROM clients c WHERE c.id=$1", [id])));
    console.log("  contact emails:", (await q("SELECT DISTINCT lower(email) e FROM contacts WHERE client_id=$1 AND email IS NOT NULL", [id])).map((r) => r.e).join(", "));
    console.log("  mail domains:", JSON.stringify(await q("SELECT split_part(lower(from_addr),'@',2) d, count(*)::int n FROM emails WHERE client_id=$1 AND direction='in' GROUP BY 1 ORDER BY 2 DESC LIMIT 4", [id])));
    console.log("  enquiries/POs/invoices:", JSON.stringify(await q("SELECT (SELECT count(*) FROM enquiries WHERE client_id=$1)::int e, (SELECT count(*) FROM purchase_orders p JOIN enquiries x ON x.id=p.enquiry_id WHERE x.client_id=$1)::int po, (SELECT count(*) FROM invoices i JOIN enquiries x ON x.id=i.enquiry_id WHERE x.client_id=$1)::int inv, (SELECT string_agg(DISTINCT currency,',') FROM invoices i JOIN enquiries x ON x.id=i.enquiry_id WHERE x.client_id=$1) cur", [id]).catch(() => [])));
  }
  console.log("1731 mails:", JSON.stringify(await q("SELECT sent_at::date::text d, direction, left(from_addr,40) f, left(to_addr,50) t, left(subject,60) s FROM emails WHERE client_id=1731 ORDER BY sent_at LIMIT 5")));
  process.exit(0);
})();
