import { one, query } from "./db";

const STOP = new Set(["ltd", "limited", "pvt", "private", "llp", "the", "and", "co", "company", "india", "indian", "of", "m", "s"]);
const FREE = /(gmail|yahoo|rediff|outlook|hotmail|live|aol|icloud|proton)/i;
const GENERIC = new Set(["paper", "papers", "mill", "mills", "industries", "industry", "pulp", "board", "boards", "packaging", "enterprises", "machinery", "machines", "machine", "rolls", "roll", "group", "works", "engineering", "steel", "products", "graphic", "trading", "traders", "corporation", "corp"]);
/** "M.P." and "MP" are the same word: dotted initials are joined before anything is compared. */
export const joinInitials = (s: string) => s.replace(/\b([a-z])\.(?=[a-z]\b)/gi, "$1");
const toks = (s: string) => joinInitials(s.toLowerCase()).replace(/\(.*?\)/g, (m) => " " + m.slice(1, -1) + " ").split(/[^a-z0-9]+/).filter((w) => w.length > 1 && !STOP.has(w));

/** The company we already have for a mail: first by the sender's own company domain, then by the company name written in it. Never creates one. */
export async function findClient(name: string | null, email: string | null): Promise<{ id: number; name: string } | null> {
  const dom = (email ?? "").split("@")[1]?.toLowerCase();
  if (dom && !FREE.test(dom)) {
    const hit = await one<{ id: number; name: string }>(
      `SELECT c.id, c.name FROM clients c WHERE NOT c.hidden AND NOT c.not_a_company AND c.id = (
         SELECT x.client_id FROM (
           SELECT client_id FROM contacts WHERE lower(email) LIKE $1 AND client_id IS NOT NULL
           UNION ALL SELECT client_id FROM emails WHERE lower(from_addr) LIKE $1 AND client_id IS NOT NULL) x
         GROUP BY x.client_id ORDER BY count(*) DESC LIMIT 1)`, [`%@${dom}`]);
    if (hit) return hit;
  }
  const n = (name ?? "").trim();
  if (!n) return null;
  const ex = await one<{ id: number; name: string }>("SELECT id, name FROM clients WHERE NOT hidden AND (lower(name)=lower($1) OR id IN (SELECT client_id FROM client_aliases WHERE lower(alias)=lower($1))) ORDER BY in_tally DESC LIMIT 1", [n]);
  if (ex) return ex;
  const want = toks(n);
  if (!want.length) return null;
  const cands = await query<{ id: number; name: string; in_tally: boolean; alias: string | null }>(
    `SELECT c.id, c.name, c.in_tally, a.alias FROM clients c LEFT JOIN client_aliases a ON a.client_id=c.id
     WHERE NOT c.hidden AND NOT c.not_a_company AND (replace(c.name,'.','') ILIKE ANY($1::text[]) OR replace(a.alias,'.','') ILIKE ANY($1::text[])) LIMIT 300`, [want.filter((w) => !GENERIC.has(w)).concat(want.length ? [] : []).map((w) => `%${w}%`).concat(want.every((w) => GENERIC.has(w)) ? [`%${want[0]}%`] : [])]);
  let best: { id: number; name: string; s: number } | null = null;
  for (const c of cands) {
    for (const label of [c.name, c.alias ?? ""]) {
      const have = new Set(toks(label)); if (!have.size) continue;
      const hit = want.filter((w) => have.has(w));
      let sc = hit.length / Math.max(want.length, have.size);
      // every word of the known name is in what was typed (or the reverse), and at least one is a distinctive word
      const distinct = hit.some((w) => !GENERIC.has(w));
      if (distinct && hit.length >= 2 && (hit.length === have.size || hit.length === want.length)) sc = Math.max(sc, 0.9);
      sc += c.in_tally ? 0.05 : 0;
      if (!best || sc > best.s) best = { id: c.id, name: c.name, s: sc };
    }
  }
  return best && best.s >= 0.6 ? { id: best.id, name: best.name } : null;
}
