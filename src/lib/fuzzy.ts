// Smart matching for the search boxes: typos ("kailsh"), words in any order, initials ("wkp" for Western Kraft Paper), the city or state, a GST number,
// saved aliases, and the contact people of a company. Works on an in-memory list of every company, refreshed every few minutes and after any edit.
import { query } from "./db";

export interface CoHit { id: number; name: string; in_tally: boolean; city: string | null; state: string | null; via?: string; score: number }
interface Entry { id: number; name: string; in_tally: boolean; city: string | null; state: string | null; tokens: string[]; initials: string; squash: string; extra: string[]; gst: string; people: { who: string; hay: string }[] }

const STOP = new Set(["pvt", "private", "ltd", "limited", "llp", "m", "s", "ms", "the", "and", "co", "company", "corp", "corporation", "of", "inc"]);
export const tokens = (s: string) => s.toLowerCase().replace(/\b([a-z])\.(?=[a-z]\b)/g, "$1").replace(/&/g, " and ").replace(/[^a-z0-9]+/g, " ").split(" ").filter(Boolean);
const meaningful = (t: string[]) => { const m = t.filter((x) => !STOP.has(x)); return m.length ? m : t; };

/** Edit distance where swapping two neighbouring letters ("westren") counts as one mistake, stopping early once it is above `max`. */
function lev(a: string, b: string, max: number): number {
  if (Math.abs(a.length - b.length) > max) return max + 1;
  let prev2: number[] = [];
  let prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i]; let rowMin = i;
    for (let j = 1; j <= b.length; j++) {
      let v = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) v = Math.min(v, prev2[j - 2] + 1);
      cur.push(v); if (v < rowMin) rowMin = v;
    }
    if (rowMin > max) return max + 1;
    prev2 = prev; prev = cur;
  }
  return prev[b.length];
}

type G = typeof globalThis & { __coIndex?: { t: number; rows: Entry[] } };
const g = globalThis as G;

async function index(): Promise<Entry[]> {
  if (g.__coIndex && Date.now() - g.__coIndex.t < 5 * 60_000) return g.__coIndex.rows;
  const cs = await query<{ id: number; name: string; in_tally: boolean; city: string | null; state: string | null; gst_no: string | null }>(
    "SELECT id, name, COALESCE(in_tally,false) AS in_tally, city, state, gst_no FROM clients WHERE NOT hidden AND NOT COALESCE(not_a_company,false)");
  const al = await query<{ client_id: number; alias: string }>("SELECT client_id, alias FROM client_aliases").catch(() => []);
  const pe = await query<{ client_id: number; name: string | null; email: string | null; phone: string | null }>("SELECT client_id, name, email, phone FROM contacts WHERE COALESCE(name,'')<>'' OR COALESCE(email,'')<>'' OR COALESCE(phone,'')<>''").catch(() => []);
  const aliasBy = new Map<number, string[]>(), peopleBy = new Map<number, Entry["people"]>();
  for (const a of al) (aliasBy.get(a.client_id) ?? aliasBy.set(a.client_id, []).get(a.client_id)!).push(a.alias);
  for (const p of pe) (peopleBy.get(p.client_id) ?? peopleBy.set(p.client_id, []).get(p.client_id)!).push({ who: p.name || p.email || "", hay: `${p.name ?? ""} ${(p.email ?? "").split("@")[0]} ${(p.phone ?? "").replace(/\D/g, "")}`.toLowerCase() });
  const rows: Entry[] = cs.map((c) => {
    const t = meaningful(tokens(c.name));
    return { id: c.id, name: c.name, in_tally: c.in_tally, city: c.city, state: c.state, tokens: t, initials: t.map((x) => x[0]).join(""), squash: tokens(c.name).join(""), extra: [...(aliasBy.get(c.id) ?? [])], gst: (c.gst_no ?? "").toLowerCase(), people: peopleBy.get(c.id) ?? [] };
  });
  g.__coIndex = { t: Date.now(), rows };
  return rows;
}
export const dropCompanyIndex = () => { g.__coIndex = undefined; };

/** How well one typed word matches one word of the name: 1 exact, .9 starts with, .7 inside / one or two typos, 0 none. */
function wordScore(q: string, w: string): number {
  if (q === w) return 1;
  if (w.startsWith(q)) return q.length >= 2 ? 0.9 : 0.5;
  if (q.length >= 3 && w.includes(q)) return 0.7;
  const max = q.length >= 8 ? 2 : q.length >= 4 ? 1 : 0;
  if (max && lev(q, w.slice(0, Math.max(q.length + 1, 3)), max) <= max) return 0.75;   // a typo near the start of the word
  if (max && lev(q, w, max) <= max) return 0.7;
  return 0;
}

function scoreEntry(e: Entry, q: string[], squashQ: string): { score: number; via?: string } {
  // every typed word must match some word of the name (or the city / state, at a lower weight)
  let total = 0, ok = true;
  for (const t of q) {
    let best = 0;
    for (const w of e.tokens) { const s = wordScore(t, w); if (s > best) best = s; }
    if (best < 0.7) { for (const w of [...tokens(e.city ?? ""), ...tokens(e.state ?? "")]) { const s = wordScore(t, w) * 0.6; if (s > best) best = s; } }
    if (best < 0.5) { ok = false; break; }
    total += best;
  }
  if (ok) {
    let s = total / q.length;
    if (e.squash.startsWith(squashQ)) s += 0.25;
    if (e.tokens[0] && q[0] && e.tokens[0].startsWith(q[0])) s += 0.1;
    return { score: s + (e.in_tally ? 0.02 : 0) };
  }
  // the letters run together ("kailash devi" -> kailashidevi), or initials ("wkp")
  if ((squashQ.length >= 3 && e.squash.startsWith(squashQ)) || (squashQ.length >= 6 && e.squash.includes(squashQ))) return { score: 0.65 };
  if (squashQ.length >= 2 && squashQ.length <= 6 && e.initials.startsWith(squashQ)) return { score: 0.6 + (e.initials === squashQ ? 0.1 : 0) };
  // a saved alias, a GST number, or one of the company's people
  for (const a of e.extra) { const at = tokens(a); if (q.every((t) => at.some((w) => wordScore(t, w) >= 0.7))) return { score: 0.62, via: `also known as ${a}` }; }
  if (squashQ.length >= 6 && e.gst && e.gst.includes(squashQ)) return { score: 0.9, via: `GST ${e.gst.toUpperCase()}` };
  // a person of the company: each typed word must START a word of their name or the first part of their email (never the email's domain), or be part of their phone
  if (squashQ.length >= 3) for (const p of e.people) { const pw = p.hay.split(/[^a-z0-9]+/).filter(Boolean); if (q.every((t) => pw.some((w) => w.startsWith(t)))) return { score: 0.55, via: p.who }; }
  return { score: 0 };
}

/** The best matching companies for what is being typed, best first. */
export async function fuzzyCompanies(text: string, limit = 8): Promise<CoHit[]> {
  const q = tokens(text).filter((t) => !STOP.has(t) || tokens(text).length === 1);
  if (!q.length) return [];
  const squashQ = tokens(text).join("");
  const out: CoHit[] = [];
  for (const e of await index()) {
    const r = scoreEntry(e, q, squashQ);
    if (r.score > 0) out.push({ id: e.id, name: e.name, in_tally: e.in_tally, city: e.city, state: e.state, via: r.via, score: r.score });
  }
  out.sort((a, b) => b.score - a.score || a.name.localeCompare(b.name));
  // when companies match by NAME, matches through a contact person are noise: leave them out
  const byName = out.some((h) => h.score >= 0.7);
  return (byName ? out.filter((h) => !(h.via && h.score < 0.6)) : out).slice(0, limit);
}
