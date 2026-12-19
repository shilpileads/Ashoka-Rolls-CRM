// Removes the enquiry 6238 that my test of the "Ashoka/Create enquiry" label made from a promo mail, and puts the mail back as it was (not on any enquiry).
// @ts-nocheck
import { getDb } from "../src/lib/db";
(async () => {
  const db = await getDb(); const q = async (s, p = []) => (await db.query(s, p)).rows;
  const E = 6238;
  const e = (await q("SELECT id, client_id, subject FROM enquiries WHERE id=$1", [E]))[0];
  console.log("enquiry:", JSON.stringify(e));
  if (!e || !/Wotan/i.test(e.subject ?? "")) { console.log("not the test enquiry: stopping"); process.exit(1); }
  await db.query("BEGIN");
  try {
    await db.query("UPDATE emails SET enquiry_id=NULL, inbox_status=NULL WHERE enquiry_id=$1", [E]);
    const tabs = (await q("SELECT table_name FROM information_schema.columns WHERE column_name='enquiry_id' AND table_schema='public'")).map((r) => r.table_name).filter((t) => !["enquiries", "emails"].includes(t));
    for (const t of tabs) { const r = await db.query(`DELETE FROM ${t} WHERE enquiry_id=$1`, [E]); if (r.affectedRows) console.log("deleted", r.affectedRows, "from", t); }
    await db.query("DELETE FROM enquiries WHERE id=$1", [E]);
    await db.query("COMMIT");
    console.log("enquiry 6238 removed; mail put back. Remaining on 6238:", JSON.stringify(await q("SELECT count(*)::int n FROM enquiries WHERE id=$1", [E])));
  } catch (err) { await db.query("ROLLBACK"); console.log("FAILED", String(err.message)); }
  process.exit(0);
})();
