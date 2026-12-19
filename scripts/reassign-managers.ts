// Who handles an enquiry, from the mails: the person whose own address SENT the quotation, else the person the enquiry was forwarded to from marketing@.
// Only Manoj Gupta counts for now. Everything else is left as it is.
// App STOPPED.   npx tsx scripts/reassign-managers.ts          -> counts and examples
//                npx tsx scripts/reassign-managers.ts --apply  -> writes (an undo file is saved first)
import fs from "node:fs";
import path from "node:path";
import { query, run } from "../src/lib/db";

const APPLY = process.argv.includes("--apply");
const PEOPLE: Record<string, string> = { "manoj.gupta@ashokarolls.com": "Manoj Gupta" }; // Sumit also sends quotations for others, so his address is not taken as "manager"

(async () => {
  const users = await query<{ id: number; name: string }>("SELECT id, name FROM app_users");
  const idOf = (name: string) => users.find((u) => u.name === name)?.id;
  // the latest piece of evidence per enquiry: a quotation sent from a person's own address beats a forward to them
  const ev = await query<{ enquiry_id: number; who: string; kind: string; at: string }>(
    `SELECT DISTINCT ON (enquiry_id) enquiry_id, who, kind, at FROM (
       SELECT m.enquiry_id, lower(m.from_addr) AS who, 'sent' AS kind, m.sent_at::text AS at, 1 AS pri FROM emails m
         WHERE m.direction='out' AND m.classification IN ('quotation','revised_quotation') AND m.enquiry_id IS NOT NULL AND lower(m.from_addr) = ANY($1)
       UNION ALL
       SELECT m.enquiry_id, lower(substring(m.to_addr from '[A-Za-z0-9._%+-]+@ashokarolls[.]com')) AS who, 'fwd' AS kind, m.sent_at::text AS at, 2 AS pri FROM emails m
         WHERE m.direction='internal' AND m.from_addr ILIKE 'marketing@%' AND m.subject ~* '^(fwd|fw):' AND m.enquiry_id IS NOT NULL
     ) x WHERE who = ANY($1) ORDER BY enquiry_id, pri, at DESC`, [Object.keys(PEOPLE)]);
  const cur = new Map((await query<{ id: number; mid: number | null; name: string | null; no: string; client: string }>(
    "SELECT e.id, e.sales_manager_id AS mid, u.name, e.enquiry_no AS no, c.name AS client FROM enquiries e JOIN clients c ON c.id=e.client_id LEFT JOIN app_users u ON u.id=e.sales_manager_id WHERE e.duplicate_of IS NULL")).map((r) => [r.id, r]));
  const changes: { id: number; from: string | null; fromId: number | null; to: string; toId: number; kind: string; label: string }[] = [];
  for (const e of ev) {
    const c = cur.get(e.enquiry_id); const to = PEOPLE[e.who]; const toId = idOf(to);
    if (!c || !toId || c.mid === toId) continue;
    changes.push({ id: e.enquiry_id, from: c.name, fromId: c.mid, to, toId, kind: e.kind, label: `${c.client} ${c.no}` });
  }
  const tally: Record<string, number> = {};
  for (const c of changes) tally[`${c.from ?? "nobody"} -> ${c.to} (${c.kind})`] = (tally[`${c.from ?? "nobody"} -> ${c.to} (${c.kind})`] ?? 0) + 1;
  console.log(`evidence found for ${ev.length} enquiries; ${changes.length} would change manager`);
  console.log(JSON.stringify(tally, null, 1));
  console.log("examples:", changes.slice(0, 8).map((c) => c.label + " " + c.from + "->" + c.to).join(" | "));
  console.log("Sahota:", changes.filter((c) => /sahota/i.test(c.label)).map((c) => c.label + " " + c.from + "->" + c.to).join(" | "));
  if (!APPLY) process.exit(0);
  fs.writeFileSync(path.resolve(process.cwd(), "..", "data", "manager-reassign-undo-2026-10-22.json"), JSON.stringify(changes.map((c) => ({ id: c.id, was: c.fromId })), null, 1));
  for (const c of changes) await run("UPDATE enquiries SET sales_manager_id=$2 WHERE id=$1", [c.id, c.toId]);
  console.log("written");
  process.exit(0);
})();
