import { getDb } from "../src/lib/db";
import { normName } from "../src/lib/ingest/billing";
import { score } from "../src/lib/tally";
import fs from "node:fs";

const GEN = new Set(["paper","papers","mill","mills","industries","industry","kraft","board","boards","packaging","enterprises","enterprise","corporation","company","co","and","of","shri","sri","shree","india","indian","traders","trading","pulp","products","tissue","tissues","private","pvt","ltd","limited","llp","the","unit","group","printers","printing","press","graphics","print","prints","publications","publication","media","engineering","engineers","works","international","exports","export","steel","steels","metal","metals","machinery","machines","machine","tech","technologies","technology","papertech","laminator","containers","packs","pack"]);
const FREE = new Set(["gmail.com","yahoo.com","yahoo.co.in","hotmail.com","outlook.com","rediffmail.com","live.com","icloud.com","ymail.com","aol.com","protonmail.com"]);

(async () => {
  const db = await getDb();
  type C = { id: number; name: string; gst: string | null; doms: string[]; city: string | null };
  const load = async (where: string) => {
    const rows = (await db.query<{ id: number; name: string; gst_no: string | null; city: string | null; doms: string[] | null }>(
      `SELECT c.id, c.name, c.gst_no, c.city,
              ARRAY(SELECT DISTINCT lower(split_part(ct.email,'@',2)) FROM contacts ct WHERE ct.client_id=c.id AND ct.email LIKE '%@%') AS doms
       FROM clients c WHERE ${where}`)).rows;
    return rows.map((r) => ({ id: r.id, name: r.name, gst: r.gst_no, city: r.city, doms: (r.doms ?? []).filter((d) => d && !FREE.has(d)) })) as C[];
  };
  const tally = await load("c.in_tally AND NOT c.hidden");
  const leads = await load("NOT c.in_tally AND NOT c.hidden AND NOT c.not_a_company");
  const toks = (n: string) => normName(n).split(" ").filter((w) => w.length > 2 && !GEN.has(w));
  const tt = tally.map((t) => ({ t, key: normName(t.name), toks: toks(t.name) }));

  const out: string[] = [];
  let flagged = 0;
  for (const l of leads) {
    const lk = normName(l.name), lt = toks(l.name);
    const hits: { t: C; why: string; s: number }[] = [];
    for (const x of tt) {
      const why: string[] = [];
      let s = 0;
      const r = score(lk, x.key);
      if (r.grade !== "none") { why.push(`name ${r.grade} ${r.s.toFixed(2)}`); s = Math.max(s, r.s); }
      const shared = lt.filter((w) => x.toks.includes(w));
      if (shared.length && lt.length && shared.length / Math.max(lt.length, 1) >= 0.5) { why.push(`shared words: ${shared.join(" ")}`); s = Math.max(s, 0.4 + 0.1 * shared.length); }
      const dom = l.doms.filter((d) => x.t.doms.includes(d));
      if (dom.length) { why.push(`same email domain ${dom.join(",")}`); s = Math.max(s, 0.85); }
      if (l.gst && x.t.gst && l.gst === x.t.gst) { why.push("same GST no"); s = 1; }
      if (why.length) hits.push({ t: x.t, why: why.join("; "), s });
    }
    hits.sort((a, b) => b.s - a.s);
    if (hits.length) {
      flagged++;
      out.push(`#${l.id} ${l.name}\n` + hits.slice(0, 3).map((h) => `     ~ ${h.t.name} (#${h.t.id})  [${h.why}]`).join("\n"));
    }
  }
  const text = `Leads checked: ${leads.length}   Tally clients: ${tally.length}   Leads with a possible look-alike: ${flagged}\n\n` + out.join("\n");
  fs.writeFileSync("../data/leads-vs-clients-audit.txt", text);
  console.log(text.slice(0, 30000));
  process.exit(0);
})();
