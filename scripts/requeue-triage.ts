// Puts every inbound mail since 10 Oct that belongs to no enquiry in front of a person (nothing was ever meant to be hidden).
import { getDb } from "../src/lib/db";
(async () => {
  const db = await getDb();
  const r = await db.query(
    `UPDATE emails SET inbox_status='triage'
     WHERE direction='in' AND enquiry_id IS NULL AND sent_at >= '2026-10-10' AND classification NOT IN ('internal')
       AND COALESCE(from_addr,'') !~* '(ashokarolls|ashokaroll1|amdllp)' AND (inbox_status IS NULL OR inbox_status='dismissed')`);
  console.log("mails now waiting in Other mail to check:", r.affectedRows);
  process.exit(0);
})();
