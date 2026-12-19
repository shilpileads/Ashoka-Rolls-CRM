// Removes the test enquiry I made to check "Save and generate costing" (client "ZZ TEST COSTING", enquiry 11023) and anything hanging off it. Stop the app first.
// @ts-nocheck
import { getDb } from "../src/lib/db";
(async () => {
  const db = await getDb(); const q = async (s: string, p: any[] = []) => (await db.query(s, p)).rows;
  const e = await q("SELECT e.id, e.enquiry_no, c.id AS cid, c.name, c.in_tally FROM enquiries e JOIN clients c ON c.id=e.client_id WHERE e.id=11023");
  console.log("found:", JSON.stringify(e));
  if (!e[0] || e[0].name !== "ZZ TEST COSTING" || e[0].in_tally) { console.log("NOT the test enquiry: nothing deleted"); process.exit(0); }
  console.log("quotes:", JSON.stringify(await q("SELECT id, quote_no FROM quotes WHERE enquiry_id=11023")));
  await db.query("DELETE FROM desk_links WHERE enquiry_id=11023");
  await db.query("DELETE FROM enquiries WHERE id=11023");
  const left = await q("SELECT count(*)::int n FROM enquiries WHERE client_id=$1", [e[0].cid]);
  if (!left[0].n) { await db.query("DELETE FROM clients WHERE id=$1 AND name='ZZ TEST COSTING' AND NOT in_tally", [e[0].cid]); }
  console.log("after:", JSON.stringify(await q("SELECT (SELECT count(*) FROM enquiries WHERE id=11023)::int e, (SELECT count(*) FROM clients WHERE name='ZZ TEST COSTING')::int c, (SELECT count(*) FROM enquiry_costings)::int k")));
  process.exit(0);
})();
