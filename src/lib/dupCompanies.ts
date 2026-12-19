import { query } from "./db";
import { cached } from "./cache";
import { clientActiveSql } from "./activity";
import { BULK_SENDER } from "./bulkSender";

/** Possible duplicate companies: read-only. Companies that look like the same business, with the reason. Nothing is merged here; each company page has the merge. */
export interface DupCo { id: number; name: string; in_tally: boolean; active: boolean; enq: number; inv: number; last: string | null; domains: string[]; aliases: string[] }
export interface DupGroup { companies: DupCo[]; reasons: string[]; strength: "strong" | "possible" }

const STOP = new Set(["pvt", "private", "ltd", "limited", "llp", "co", "company", "corp", "corporation", "inc", "the", "and", "of", "ms", "m", "s", "unit", "plant", "division", "div", "industries", "industry", "india", "indian", "group", "enterprises", "enterprise", "traders", "trading", "papers", "paper", "mills", "mill"]);
// words that carry little identity on their own for this trade; the first group above is stripped for the strict key, the paper / mills words are kept for the loose one
const WEAK = new Set(["pvt", "private", "ltd", "limited", "llp", "co", "company", "corp", "corporation", "inc", "the", "and", "of", "ms", "m", "s", "unit", "plant", "division", "div", "group"]);
const FREE = /^(gmail|yahoo|yahoo\.co|ymail|hotmail|outlook|live|rediffmail|rediff|aol|icloud|proton|protonmail|msn|googlemail|mail|zoho|sify|vsnl|airtel|bsnl|me)\./i;
const own = /ashokarolls|ashoka-rolls|credflow|amdllp/i;

const tokens = (name: string, drop: Set<string>) => name.toLowerCase().replace(/\b([a-z])\.(?=[a-z]\b)/g, "$1").replace(/&/g, " and ").replace(/m\/s\.?/g, " ").replace(/[^a-z0-9 ]+/g, " ").split(/\s+/).filter((w) => w && !drop.has(w));
const stem = (w: string) => w.replace(/(ies)$/, "y").replace(/(s)$/, "");

export const findDuplicateCompanies = () => cached("dupco", 600_000, async (): Promise<{ groups: DupGroup[]; companies: number }> => {
  const cs = await query<{ id: number; name: string; in_tally: boolean; active: boolean; enq: number; inv: number; last: string | null; gst: string | null }>(
    `SELECT c.id, c.name, c.in_tally, ${clientActiveSql("c")} AS active, c.gst_no AS gst,
            (SELECT count(*)::int FROM enquiries e WHERE e.client_id=c.id AND e.duplicate_of IS NULL AND e.source NOT IN ('Tally','Invoice (Credflow)')) AS enq,
            (SELECT count(*)::int FROM invoices i JOIN enquiries e ON e.id=i.enquiry_id WHERE e.client_id=c.id) AS inv,
            (SELECT max(e.enquiry_date)::text FROM enquiries e WHERE e.client_id=c.id AND e.duplicate_of IS NULL) AS last
     FROM clients c WHERE NOT c.hidden AND NOT c.not_a_company AND EXISTS (SELECT 1 FROM enquiries e WHERE e.client_id=c.id AND e.duplicate_of IS NULL)`);
  const emails = await query<{ client_id: number; d: string }>(
    "SELECT DISTINCT client_id, lower(split_part(email,'@',2)) AS d FROM contacts WHERE email LIKE '%@%' AND client_id = ANY($1::int[])", [cs.map((c) => c.id)]);
  const aliasRows = await query<{ client_id: number; alias: string }>("SELECT client_id, alias FROM client_aliases WHERE client_id = ANY($1::int[])", [cs.map((c) => c.id)]);
  const gstAddr = await query<{ client_id: number; g: string }>("SELECT DISTINCT client_id, upper(trim(gst_no)) AS g FROM client_addresses WHERE gst_no IS NOT NULL AND length(trim(gst_no)) >= 10 AND client_id = ANY($1::int[])", [cs.map((c) => c.id)]);

  const byId = new Map(cs.map((c) => [c.id, c]));
  const domains = new Map<number, Set<string>>(), aliases = new Map<number, string[]>();
  for (const e of emails) { if (!e.d || FREE.test(e.d + ".") || FREE.test(e.d) || own.test(e.d) || BULK_SENDER.test("@" + e.d)) continue; (domains.get(e.client_id) ?? domains.set(e.client_id, new Set()).get(e.client_id)!).add(e.d); }
  for (const a of aliasRows) aliases.set(a.client_id, [...(aliases.get(a.client_id) ?? []), a.alias]);

  const sets: { ids: number[]; reasons: string[]; strength: "strong" | "possible" }[] = [];
  const seen = new Set<string>();
  const add = (ids: number[], reasons: string[], strength: "strong" | "possible") => { const u = [...new Set(ids)].sort((x, y) => x - y); const k = u.join(","); if (u.length < 2 || seen.has(k)) return; seen.add(k); sets.push({ ids: u, reasons, strength }); };

  // STRONG: the same name apart from Pvt / Ltd / LLP, the same distinctive name, one name being another's other name, or the same GST number. Chained with union-find.
  const parent = new Map<number, number>(); const why = new Map<number, Set<string>>();
  const find = (x: number): number => { let r = x; while ((parent.get(r) ?? r) !== r) r = parent.get(r)!; parent.set(x, r); return r; };
  const link = (a: number, b: number, reason: string) => { const ra = find(a), rb = find(b); if (ra !== rb) { parent.set(ra, rb); const m = why.get(rb) ?? new Set<string>(); for (const x of why.get(ra) ?? []) m.add(x); why.set(rb, m); } const r = find(a); (why.get(r) ?? why.set(r, new Set<string>()).get(r)!).add(reason); };
  const strict = new Map<string, number[]>(), loose = new Map<string, number[]>(), sig = new Map<number, string[]>();
  for (const c of cs) {
    const t = tokens(c.name, WEAK).map(stem), t2 = tokens(c.name, STOP).map(stem);
    sig.set(c.id, t2.length ? t2 : t);
    const k = [...t].sort().join(" "); if (k) strict.set(k, [...(strict.get(k) ?? []), c.id]);
    const l = [...(t2.length ? t2 : t)].sort().join(" "); if (l) loose.set(l, [...(loose.get(l) ?? []), c.id]);
  }
  for (const ids of strict.values()) for (let i = 1; i < ids.length; i++) link(ids[0], ids[i], "same name apart from Pvt / Ltd / LLP");
  for (const ids of loose.values()) for (let i = 1; i < ids.length; i++) link(ids[0], ids[i], "same distinctive name (Paper / Mills / Industries left out)");
  const nameKey = new Map(cs.map((c) => [c.name.toLowerCase().trim(), c.id]));
  for (const [cid, list] of aliases) for (const a of list) { const o = nameKey.get(a.toLowerCase().trim()); if (o && o !== cid) link(cid, o, "listed as the other's other name"); }
  const byGst = new Map<string, Set<number>>();
  for (const c of cs) if (c.gst && c.gst.trim().length >= 10) { const g = c.gst.trim().toUpperCase(); (byGst.get(g) ?? byGst.set(g, new Set()).get(g)!).add(c.id); }
  for (const g of gstAddr) (byGst.get(g.g) ?? byGst.set(g.g, new Set()).get(g.g)!).add(g.client_id);
  for (const [g, set] of byGst) { const ids = [...set]; if (ids.length < 2 || ids.length > 4) continue; for (let i = 1; i < ids.length; i++) link(ids[0], ids[i], `same GST number (${g})`); }
  const strong = new Map<number, number[]>();
  for (const c of cs) if (parent.has(c.id) || [...parent.values()].includes(c.id)) (strong.get(find(c.id)) ?? strong.set(find(c.id), []).get(find(c.id))!).push(c.id);
  const inStrong = new Map<number, number>(); // company -> its strong group root
  for (const [r, ids] of strong) { add(ids, [...(why.get(r) ?? [])], "strong"); for (const i of ids) inStrong.set(i, r); }

  // POSSIBLE: the same first distinctive word ("Meenu Paper Mills" / "Meenu Papers Ltd"); not chained, one small group per word
  const byFirst = new Map<string, number[]>();
  for (const c of cs) { const w = sig.get(c.id)?.[0]; if (w && w.length >= 4) byFirst.set(w, [...(byFirst.get(w) ?? []), c.id]); }
  for (const [w, ids] of byFirst) {
    if (ids.length < 2 || ids.length > 6) continue;
    if (new Set(ids.map((i) => inStrong.get(i) ?? -i)).size === 1) continue;       // already one strong group
    add(ids, [`names start with the same word (${w})`], "possible");
  }
  // POSSIBLE: exactly two companies that share a company e-mail domain (a domain on many companies is a partner or platform, so it is ignored)
  const byDom = new Map<string, number[]>();
  for (const [cid, set] of domains) for (const d of set) byDom.set(d, [...(byDom.get(d) ?? []), cid]);
  for (const [d, ids] of byDom) { if (ids.length !== 2) continue; if (inStrong.has(ids[0]) && inStrong.get(ids[0]) === inStrong.get(ids[1])) continue; add(ids, [`same e-mail domain (${d})`], "possible"); }

  const out: DupGroup[] = sets.map((g) => ({
    strength: g.strength,
    companies: g.ids.map((i) => byId.get(i)!).filter(Boolean).sort((a, b) => Number(b.in_tally) - Number(a.in_tally) || b.enq - a.enq).map((c) => ({ id: c.id, name: c.name, in_tally: c.in_tally, active: c.active, enq: c.enq, inv: c.inv, last: c.last, domains: [...(domains.get(c.id) ?? [])].slice(0, 3), aliases: (aliases.get(c.id) ?? []).slice(0, 3) })),
    reasons: g.reasons,
  }));
  out.sort((a, b) => Number(b.strength === "strong") - Number(a.strength === "strong") || b.companies.length - a.companies.length || a.companies[0].name.localeCompare(b.companies[0].name));
  return { groups: out, companies: cs.length };
});
