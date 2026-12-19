// Merges the leads the user approved into their Tally clients, and prints what each client looks like before and after.
// Also prints, read-only, how "Subam Paper and Boards Pvt Ltd" came to be marked as a Tally client.
import { getDb } from "../src/lib/db";
import { mergeClients } from "../src/lib/tally";

const PAIRS: [string, string][] = [
  ["Kerya Paper", "Keryas Paper Industry LLC"],
  ["Keryas Paper", "Keryas Paper Industry LLC"],
  ["Shantamani Paper Industries", "SHANTAMANI PAPER MILLS LLP"],
  ["Kumar Engineering Co", "KUMAR ENGINEERING INDIA"],
  ["Silverton Pulp and Papers Pvt. Ltd.", "SILVERTOAN PAPERS LIMITED"],
];

(async () => {
  const db = await getDb();
  const find = async (name: string, tally: boolean) => (await db.query<{ id: number; name: string }>(
    "SELECT id, name FROM clients WHERE lower(name)=lower($1) AND in_tally=$2 ORDER BY id", [name, tally])).rows;
  const sum = async (id: number) => (await db.query<{ enq: number; con: number; mails: number }>(
    "SELECT (SELECT count(*)::int FROM enquiries WHERE client_id=$1) enq, (SELECT count(*)::int FROM contacts WHERE client_id=$1) con, (SELECT count(*)::int FROM emails WHERE client_id=$1) mails", [id])).rows[0];
  for (const [a, b] of PAIRS) {
    const from = (await find(a, false))[0] ?? (await db.query<{ id: number; name: string }>("SELECT id, name FROM clients WHERE NOT in_tally AND lower(name) LIKE lower($1) ORDER BY id LIMIT 1", [a.split(" ").slice(0, 2).join(" ") + "%"])).rows[0];
    const into = (await find(b, true))[0];
    if (!from || !into) { console.log(`SKIP ${a} -> ${b}: ${from ? "" : "lead not found "}${into ? "" : "Tally client not found"}`); continue; }
    console.log(`BEFORE ${from.id} ${from.name}`, JSON.stringify(await sum(from.id)), `=> ${into.id} ${into.name}`, JSON.stringify(await sum(into.id)));
    await mergeClients(from.id, into.id);
    console.log(`AFTER  ${into.id} ${into.name}`, JSON.stringify(await sum(into.id)));
  }
  const s = (await db.query("SELECT id, name, in_tally, tally_name, tally_units, tally_match, customer_type FROM clients WHERE name ILIKE '%subam%'")).rows;
  console.log("SUBAM", JSON.stringify(s));
  const by = (await db.query("SELECT coalesce(tally_match,'(none)') m, count(*)::int n FROM clients WHERE in_tally GROUP BY 1 ORDER BY 2 DESC")).rows;
  console.log("in_tally by tally_match", JSON.stringify(by));
  process.exit(0);
})();
