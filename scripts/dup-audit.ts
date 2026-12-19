// READ-ONLY: leads that look like a Tally client written another way (a letter off, a word added or dropped, or the same email domain).
// Prints a list for a person to confirm. Changes nothing. Stop the app first (one database process only).
import { getDb } from "../src/lib/db";
import fs from "node:fs";

const GEN = new Set(["paper", "papers", "mill", "mills", "industries", "industry", "kraft", "board", "boards", "packaging", "enterprises", "enterprise", "corporation", "company", "co", "and", "of", "the", "ltd", "limited", "pvt", "private", "llp", "llc", "india", "indian", "group", "products", "pulp", "works", "engineering", "steel", "machinery", "machines", "rolls", "roll", "traders", "trading", "exports", "polymers", "textiles", "textile", "unit", "plant", "division"]);
const FREE = /(gmail|yahoo|ymail|rediff|outlook|hotmail|live|aol|icloud|proton)/i;
const toks = (s: string) => s.toLowerCase().replace(/[^a-z0-9 ]+/g, " ").split(/\s+/).filter((w) => w.length > 1);
const dist = (a: string, b: string) => {
  if (Math.abs(a.length - b.length) > 1) return 9;
  const d: number[][] = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array(b.length).fill(0)]);
  for (let j = 1; j <= b.length; j++) d[0][j] = j;
  for (let i = 1; i <= a.length; i++) for (let j = 1; j <= b.length; j++) d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
  return d[a.length][b.length];
};

(async () => {
  const db = await getDb();
  const all = (await db.query<{ id: number; name: string; in_tally: boolean }>("SELECT id, name, in_tally FROM clients WHERE NOT hidden AND NOT not_a_company")).rows;
  const domOf = new Map<number, Set<string>>();
  const doms = (await db.query<{ client_id: number; dom: string }>(
    `SELECT client_id, lower(split_part(email,'@',2)) AS dom FROM contacts WHERE client_id IS NOT NULL AND email LIKE '%@%'
     UNION SELECT client_id, lower(split_part(from_addr,'@',2)) FROM emails WHERE client_id IS NOT NULL AND from_addr LIKE '%@%'`)).rows;
  for (const r of doms) if (r.dom && !FREE.test(r.dom)) (domOf.get(r.client_id) ?? domOf.set(r.client_id, new Set()).get(r.client_id)!).add(r.dom);
  // a domain shared by many companies (a forwarder, a group mail) says nothing about who is who
  const domUse = new Map<string, number>();
  for (const set of domOf.values()) for (const d of set) domUse.set(d, (domUse.get(d) ?? 0) + 1);
  const counts = new Map<number, { enq: number; mails: number }>();
  for (const r of (await db.query<{ id: number; enq: number; mails: number }>(
    "SELECT c.id, (SELECT count(*)::int FROM enquiries e WHERE e.client_id=c.id) enq, (SELECT count(*)::int FROM emails m WHERE m.client_id=c.id) mails FROM clients c")).rows) counts.set(r.id, r);

  const tally = all.filter((c) => c.in_tally);
  const leads = all.filter((c) => !c.in_tally);
  const out: { lead: typeof leads[0]; t: typeof tally[0]; why: string }[] = [];
  const same = (a: string[], b: string[]) => a.length === b.length && a.every((w) => b.some((x) => x === w || (w.length >= 4 && x.length >= 4 && dist(w, x) <= 1)));
  const amb: string[] = [];
  for (const l of leads) {
    const lt = toks(l.name).filter((w) => !GEN.has(w));
    const found: { t: typeof tally[0]; why: string }[] = [];
    for (const t of tally) {
      const tt = toks(t.name).filter((w) => !GEN.has(w));
      const sameDom = [...(domOf.get(l.id) ?? [])].some((d) => (domUse.get(d) ?? 0) <= 3 && domOf.get(t.id)?.has(d));
      // the distinctive words are the same set (a letter off allowed): "Kerya Paper" / "Keryas Paper Industry LLC"
      if (lt.length && tt.length && same(lt, tt)) found.push({ t, why: lt.every((w) => tt.includes(w)) ? "same distinctive words" : "spelt a letter off" });
      else if (sameDom) found.push({ t, why: "same email domain" });
    }
    if (found.length === 1) out.push({ lead: l, t: found[0].t, why: found[0].why });
    else if (found.length > 1) amb.push(`${l.id}	${l.name}	(${found.length} Tally clients fit: ${found.slice(0, 4).map((f) => f.t.name).join(" | ")})`);
  }
  const lines = out.map((r) => `${r.lead.id}\t${r.lead.name}\t(enq ${counts.get(r.lead.id)?.enq ?? 0}, mails ${counts.get(r.lead.id)?.mails ?? 0})\t=>\t${r.t.id}\t${r.t.name}\t[${r.why}]`);
  fs.writeFileSync("../data/dup-audit.txt", lines.join("\n"));
  console.log(`${leads.length} leads, ${tally.length} Tally clients: ${out.length} with exactly one likely Tally match, ${amb.length} with several`);
  console.log(lines.slice(0, 80).join("\n"));
  process.exit(0);
})();
