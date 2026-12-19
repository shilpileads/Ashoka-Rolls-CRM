// Marks M080 (Kailashidevi) and M081 (Meenu) as with the sales manager (Anjani, named on both PDFs). Undo: set status back to 'draft', handed_at/handed_to/handed_via NULL on those two quotes.
// @ts-nocheck
import { getDb } from "../src/lib/db";
(async () => {
  const db = await getDb(); const q = async (s, p = []) => (await db.query(s, p)).rows;
  const an = (await q("SELECT id FROM app_users WHERE name ILIKE 'anjani%' AND active LIMIT 1"))[0]?.id;
  for (const no of ["ARLLP/SSPMPL/2026-27/M080", "ARLLP/SSPMPL/2026-27/M081"]) {
    const r = await q("UPDATE quotes SET status='with_manager', handed_at=now(), handed_to=$2, handed_via='whatsapp', mgr_shared_at=now() WHERE quote_no=$1 AND NOT is_test AND status='draft' RETURNING id, enquiry_id", [no, an]);
    for (const x of r) await db.query("INSERT INTO activity (enquiry_id, action, detail) VALUES ($1,'Quotation given to sales manager',$2)", [x.enquiry_id, no + " - Anjani"]);
    console.log(no, r);
  }
  process.exit(0);
})();
