import { getDb } from "../src/lib/db";
(async () => {
  const db = await getDb();
  const r = await db.query(`UPDATE documents SET enquiry_id=NULL WHERE gmail_msg_id IN (SELECT gmail_msg_id FROM emails WHERE subject ILIKE '%INQ#10918803%') AND enquiry_id=854`);
  console.log("drawings unlinked from the couch roll enquiry:", r.affectedRows);
  process.exit(0);
})();
