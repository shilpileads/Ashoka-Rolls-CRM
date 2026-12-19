// @ts-nocheck
import { getDb } from "../src/lib/db";
(async () => {
  const db = await getDb();
  console.log((await db.query("SELECT invoice_no, invoice_date::text d, amount FROM invoices WHERE enquiry_id IN (SELECT id FROM enquiries WHERE client_id=113) ORDER BY invoice_date")).rows);
  process.exit(0);
})();
