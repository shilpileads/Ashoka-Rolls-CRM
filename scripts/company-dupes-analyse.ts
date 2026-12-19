// READ-ONLY. Finds companies that are the same company under different spellings, so they can be merged into one.
// Writes data/company-dupes-proposal-2026-11-05.json + .md
// @ts-nocheck
import fs from "node:fs";
import { getDb } from "../src/lib/db";
const LEGAL = new Set(["pvt", "private", "ltd", "limited", "llp", "company", "co", "corp", "corporation", "p", "the", "ms", "m", "s", "and", "inc", "pte", "fze", "llc", "gmbh", "sa", "plc", "india"]);
const norm = (n: string) => {
  const main = n.toLowerCase().replace(/&/g, " and ").replace(/\([^)]*\)/g, " ").replace(/[^a-z0-9 ]+/g, " ");
  return main.split(/\s+/).filter((w) => w && !LEGAL.has(w)).join(" ");
};
const where = (n: string) => ((n.toLowerCase().match(/\(([^)]*)\)/g) ?? []).join(" ") + " " + (n.toLowerCase().match(/\b(dubai|uae|abu dhabi|sharjah|saharanpur|muzaffarnagar|ahmedabad|gujarat|nepal|bangladesh|usa|china)\b/g) ?? []).join(" ")).trim();
(async () => {
  const db = await getDb(); const q = async (s: string, p: unknown[] = []) => (await db.query<any>(s, p)).rows;
  const cl = await q(`SELECT c.id, c.name, COALESCE(c.in_tally,false) in_tally, c.gst_no, c.city, c.state, c.market_type, c.hidden, COALESCE(c.not_a_company,false) nac,
     (SELECT count(*) FROM enquiries e WHERE e.client_id=c.id)::int enq, (SELECT count(*) FROM purchase_orders p JOIN enquiries e ON e.id=p.enquiry_id WHERE e.client_id=c.id)::int pos,
     (SELECT count(*) FROM invoices i JOIN enquiries e ON e.id=i.enquiry_id WHERE e.client_id=c.id)::int invs, (SELECT count(*) FROM emails m WHERE m.client_id=c.id)::int mails,
     (SELECT string_agg(DISTINCT split_part(lower(ct.email),'@',2), ',') FROM contacts ct WHERE ct.client_id=c.id AND ct.email ~ '@' AND ct.email !~* '(gmail|yahoo|hotmail|outlook|rediff|credflow|ashokaroll|amdllp)') doms
     FROM clients c WHERE NOT c.hidden AND NOT COALESCE(c.not_a_company,false)`);
  const groups = new Map<string, any[]>();
  for (const c of cl) { const k = norm(c.name); if (!k) continue; (groups.get(k) ?? groups.set(k, []).get(k)!).push(c); }
  // also: same GST number, or the same company mail domain, joins groups (union-find)
  const parent = new Map<number, number>(); const find = (x: number): number => (parent.get(x) === x || !parent.has(x) ? x : (parent.set(x, find(parent.get(x)!)), parent.get(x)!));
  const union = (a: number, b: number) => { const ra = find(a), rb = find(b); if (ra !== rb) parent.set(ra, rb); };
  for (const c of cl) parent.set(c.id, c.id);
  for (const g of groups.values()) for (let i = 1; i < g.length; i++) union(g[0].id, g[i].id);
  const byGst = new Map<string, number[]>(); for (const c of cl) if (c.gst_no) { const k = c.gst_no.trim().toUpperCase(); byGst.set(k, [...(byGst.get(k) ?? []), c.id]); }
  for (const ids of byGst.values()) for (let i = 1; i < ids.length; i++) union(ids[0], ids[i]);
  const byDom = new Map<string, number[]>(); for (const c of cl) for (const d of (c.doms ?? "").split(",").filter(Boolean)) byDom.set(d, [...(byDom.get(d) ?? []), c.id]);
  const domGroups = [...byDom.entries()].filter(([, ids]) => new Set(ids).size > 1);
  const final = new Map<number, any[]>(); for (const c of cl) { const r = find(c.id); (final.get(r) ?? final.set(r, []).get(r)!).push(c); }
  const dupes = [...final.values()].filter((g) => g.length > 1).sort((a, b) => b.reduce((s, x) => s + x.enq, 0) - a.reduce((s, x) => s + x.enq, 0));
  // keep the record with the most history as the survivor
  const proposal = dupes.map((g) => { const s = [...g].sort((a, b) => (b.in_tally - a.in_tally) || (b.enq + b.pos + b.invs) - (a.enq + a.pos + a.invs))[0]; return { survivor: s.id, members: g.map((x) => ({ id: x.id, name: x.name, in_tally: x.in_tally, gst: x.gst_no, city: x.city, loc: where(x.name), enq: x.enq, pos: x.pos, invs: x.invs, mails: x.mails, doms: x.doms })) }; });
  fs.writeFileSync("../data/company-dupes-proposal-2026-11-05.json", JSON.stringify(proposal));
  let md = `# Companies that look like duplicates: ${proposal.length} groups, ${proposal.reduce((s, g) => s + g.members.length - 1, 0)} extra records\n\n`;
  for (const g of proposal) md += `## ${g.members.find((m) => m.id === g.survivor).name}\n` + g.members.map((m) => `- ${m.id === g.survivor ? "KEEP" : "merge in"} #${m.id} ${m.name} | ${m.in_tally ? "Tally" : "lead"} | GST ${m.gst ?? "-"} | ${[m.city, m.loc].filter(Boolean).join(" / ") || "-"} | ${m.enq} enq, ${m.pos} POs, ${m.invs} inv, ${m.mails} mails | ${m.doms ?? ""}`).join("\n") + "\n\n";
  fs.writeFileSync("../data/company-dupes-proposal-2026-11-05.md", md);
  console.log("companies:", cl.length, "| duplicate groups:", proposal.length, "| extra records to fold:", proposal.reduce((s, g) => s + g.members.length - 1, 0));
  console.log("top 12 groups:\n" + proposal.slice(0, 12).map((g) => g.members.map((m) => `${m.id === g.survivor ? "*" : " "}#${m.id} ${m.name.slice(0, 44)} [${m.enq}e/${m.pos}po/${m.invs}i]${m.gst ? " GST" + m.gst.slice(0, 4) : ""}`).join("\n")).join("\n--\n"));
  console.log("\nSTAR PAPER:\n" + (await q("SELECT c.id, c.name, c.in_tally, c.gst_no, c.city, c.state, c.market_type, (SELECT count(*) FROM enquiries WHERE client_id=c.id)::int enq, (SELECT string_agg(DISTINCT split_part(lower(ct.email),'@',2), ',') FROM contacts ct WHERE ct.client_id=c.id) doms FROM clients c WHERE c.name ILIKE '%star paper%' OR c.name ILIKE '%starpaper%' ORDER BY c.id")).map((r) => JSON.stringify(r)).join("\n"));
  process.exit(0);
})();
