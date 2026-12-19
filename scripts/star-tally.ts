// READ-ONLY: companies with "star" in their name that come from Tally, and the Tally spellings saved as aliases.
// @ts-nocheck
import { getDb } from "../src/lib/db";
(async () => {
  const db = await getDb(); const q = async (s, p = []) => (await db.query(s, p)).rows;
  console.log("cols:", (await q("SELECT column_name FROM information_schema.columns WHERE table_name='clients' AND column_name ~ 'tally|ledger'")).map((r) => r.column_name).join(","));
  console.log("IN TALLY, name has 'star':"); for (const r of await q("SELECT id, name, tally_name, city, market_type, gst_no FROM clients WHERE in_tally AND (name ILIKE '%star%' OR tally_name ILIKE '%star%') AND NOT hidden ORDER BY name")) console.log(" ", JSON.stringify(r));
  console.log("ALIASES with 'star' (other spellings, some from Tally):"); for (const r of await q("SELECT a.client_id, c.name, a.alias FROM client_aliases a JOIN clients c ON c.id=a.client_id WHERE a.alias ILIKE '%star%' ORDER BY a.client_id")) console.log(" ", JSON.stringify(r));
  console.log("NOT in Tally, name has 'star':"); for (const r of await q("SELECT id, name FROM clients WHERE NOT COALESCE(in_tally,false) AND name ILIKE '%star%' AND NOT hidden")) console.log(" ", JSON.stringify(r));
  process.exit(0);
})();
