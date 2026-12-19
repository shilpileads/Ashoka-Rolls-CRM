// READ-ONLY
// @ts-nocheck
import { getDb } from "../src/lib/db";
(async () => {
  const db = await getDb(); const q = async (s, p = []) => (await db.query(s, p)).rows;
  console.log(JSON.stringify(await q(`SELECT (SELECT count(*) FROM purchase_orders)::int pos, (SELECT count(*) FROM purchase_orders WHERE quote_id IS NOT NULL)::int pos_linked,
     (SELECT count(*) FROM (SELECT enquiry_id FROM purchase_orders GROUP BY enquiry_id HAVING count(*)>1) x)::int enquiries_with_many_pos,
     (SELECT count(*) FROM (SELECT enquiry_id FROM quotes WHERE NOT is_test GROUP BY enquiry_id HAVING count(DISTINCT quote_no)>1) y)::int enquiries_with_many_quote_numbers,
     (SELECT count(*) FROM enquiries)::int enquiries`)));
  console.log("many-PO enquiries are quotation enquiries? ", JSON.stringify(await q(`SELECT count(*)::int n FROM (SELECT p.enquiry_id FROM purchase_orders p GROUP BY p.enquiry_id HAVING count(*)>1) x WHERE EXISTS (SELECT 1 FROM quotes q WHERE q.enquiry_id=x.enquiry_id AND NOT q.is_test)`)));
  process.exit(0);
})();
