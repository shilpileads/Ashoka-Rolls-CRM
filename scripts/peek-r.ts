import { getDb } from "../src/lib/db";
(async () => {
  const db = await getDb();
  console.table((await db.query(`SELECT r.enquiry_id, r.line_no, r.roll_type, r.coating, r.qty, r.dia::float8 dia, r.fl::float8 fl, left(r.other_spec,60) spec, e.jobwork_types jw, c.hidden FROM enquiry_rolls r JOIN enquiries e ON e.id=r.enquiry_id JOIN clients c ON c.id=e.client_id WHERE r.enquiry_id IN (2311,1655,1673) ORDER BY 1,2`)).rows);
  console.table((await db.query(`SELECT key, value FROM settings WHERE key='quote_due_hours'`)).rows);
  process.exit(0);
})();
