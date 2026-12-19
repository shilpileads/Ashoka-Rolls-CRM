import { getDb } from "../src/lib/db";
import { normName } from "../src/lib/ingest/billing";
import { score } from "../src/lib/tally";
import fs from "node:fs";
const GEN = new Set(["paper","papers","mill","mills","industries","industry","kraft","board","boards","packaging","enterprises","enterprise","corporation","company","co","and","of","shri","sri","shree","india","indian","traders","trading","pulp","products","tissue","tissues","private","pvt","ltd","limited","llp","the","unit","group"]);
(async () => {
  const db = await getDb();
  const t = (await db.query<{ id: number; name: string }>("SELECT id,name FROM clients WHERE in_tally")).rows.map(x => ({ ...x, key: normName(x.name) }));
  const o = (await db.query<{ id: number; name: string; loc: string|null; enq: number; mails: number; first: string|null }>(
    `SELECT c.id,c.name,c.serviced_from loc,(SELECT count(*)::int FROM enquiries e WHERE e.client_id=c.id) enq,
     (SELECT count(*)::int FROM emails m WHERE m.client_id=c.id) mails,(SELECT min(enquiry_date)::text FROM enquiries e WHERE e.client_id=c.id) first
     FROM clients c WHERE NOT in_tally ORDER BY name`)).rows;
  const lines: string[] = [];
  for (const c of o) {
    const k = normName(c.name); const toks = k.split(" ").filter(w => w.length > 2 && !GEN.has(w));
    const cand = t.map(x => ({ x, s: score(k, x.key).s, shared: toks.filter(w => x.key.split(" ").includes(w)).length }))
      .filter(r => r.s > 0.3 || r.shared > 0).sort((a, b) => b.s - a.s || b.shared - a.shared).slice(0, 2);
    lines.push(`${c.id}|${c.name}|${c.loc ?? ""}|enq${c.enq}|mail${c.mails}|${c.first ?? ""}` + (cand.length ? "  ~~  " + cand.map(r => `${r.x.name} [${r.s.toFixed(2)}]`).join(" ;; ") : ""));
  }
  fs.writeFileSync("../data/nottally-audit.txt", lines.join("\n"));
  console.log(lines.length, "written");
  process.exit(0);
})();

