// Sets the coating we are asked to apply on the two return rolls of the Keryas enquiry 10957 (from the client's mail). Stop the app first.
// @ts-nocheck
import { getDb } from "../src/lib/db";
(async () => {
  const db = await getDb();
  await db.query("UPDATE enquiry_rolls SET our_coating='Ash Ceramic' WHERE enquiry_id=10957 AND line_no=1");
  await db.query("UPDATE enquiry_rolls SET our_coating='Wire Stone or Black diamond' WHERE enquiry_id=10957 AND line_no=2");
  console.log(JSON.stringify((await db.query("SELECT line_no, roll_type, qty, dia, fl, our_coating, other_spec FROM enquiry_rolls WHERE enquiry_id=10957 ORDER BY line_no")).rows));
  process.exit(0);
})();
