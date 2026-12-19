// Enquiries that were marked as a hidden duplicate of another enquiry but carry live quotations (2 of them, incl. Star Paper's M071 enquiry 1446) are un-marked,
// and enquiry 1446 gets its sales manager (P R Sinha, as the user said).
// Undo: set duplicate_of back to the printed values; set sales_manager_id back to NULL on 1446.
// @ts-nocheck
import { getDb } from "../src/lib/db";
(async () => {
  const db = await getDb(); const q = async (s: string, p: unknown[] = []) => (await db.query<any>(s, p)).rows;
  const rows = await q("SELECT id, duplicate_of FROM enquiries e WHERE duplicate_of IS NOT NULL AND EXISTS (SELECT 1 FROM quotes q WHERE q.enquiry_id=e.id AND NOT q.is_test)");
  console.log("UNDO duplicate_of values:", JSON.stringify(rows));
  for (const r of rows) await db.query("UPDATE enquiries SET duplicate_of=NULL WHERE id=$1", [r.id]);
  const sinha = (await q("SELECT id, name FROM app_users WHERE name ILIKE 'p%r%sinha%' LIMIT 1"))[0];
  console.log("manager:", JSON.stringify(sinha));
  if (sinha) { await db.query("UPDATE enquiries SET sales_manager_id=$1 WHERE id=1446 AND sales_manager_id IS NULL", [sinha.id]); await db.query("INSERT INTO activity (enquiry_id, action, detail) VALUES (1446,'Sales manager set',$1)", [sinha.name]); }
  console.log("un-marked", rows.length, "enquiries");
  process.exit(0);
})();
