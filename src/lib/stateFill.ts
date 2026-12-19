// Works out each company's STATE (and an address when there is none) from what the app already holds: the GST number, the invoices' place of supply,
// the place printed on quotations, and the address block on the PI / quotation PDFs (state name, GSTIN or PIN code). Nothing is guessed from the name.
import fs from "node:fs";
import path from "node:path";
import { query, run } from "./db";
import { extractText } from "./ingest/extract";

const GST_STATE: Record<string, string> = {
  "01": "Jammu & Kashmir", "02": "Himachal Pradesh", "03": "Punjab", "04": "Chandigarh", "05": "Uttarakhand", "06": "Haryana", "07": "Delhi", "08": "Rajasthan", "09": "Uttar Pradesh", "10": "Bihar",
  "11": "Sikkim", "12": "Arunachal Pradesh", "13": "Nagaland", "14": "Manipur", "15": "Mizoram", "16": "Tripura", "17": "Meghalaya", "18": "Assam", "19": "West Bengal", "20": "Jharkhand",
  "21": "Odisha", "22": "Chhattisgarh", "23": "Madhya Pradesh", "24": "Gujarat", "25": "Daman & Diu", "26": "Dadra & Nagar Haveli", "27": "Maharashtra", "28": "Andhra Pradesh", "29": "Karnataka",
  "30": "Goa", "31": "Lakshadweep", "32": "Kerala", "33": "Tamil Nadu", "34": "Puducherry", "35": "Andaman & Nicobar", "36": "Telangana", "37": "Andhra Pradesh", "38": "Ladakh",
};
const STATES = [...new Set(Object.values(GST_STATE))];
const ALIASES: [RegExp, string][] = [[/\bU\.?\s?P\.?\b(?!\w)/, "Uttar Pradesh"], [/\bM\.?\s?P\.?\b(?!\w)/, "Madhya Pradesh"], [/\bW\.?\s?B\.?\b(?!\w)/, "West Bengal"], [/\bJ\s?&\s?K\b/i, "Jammu & Kashmir"], [/\bNew Delhi\b/i, "Delhi"], [/\bOrissa\b/i, "Odisha"], [/\bUttaranchal\b/i, "Uttarakhand"], [/\bPondicherry\b/i, "Puducherry"]];
const OWN_GST = /ABNFA7944B/;   // our own GST number, printed on every document of ours

/** The state a text names, or null: a state's own name, a common short form, or a 6-digit PIN code. */
export function stateFromText(t: string, opts: { alias?: boolean; names?: boolean } = {}): { state: string; how: string } | null {
  const text = t.replace(/\s+/g, " ");
  for (const m of text.matchAll(/\b(\d{2})[A-Z]{5}\d{4}[A-Z][A-Z0-9]Z[A-Z0-9]\b/g)) if (!OWN_GST.test(m[0]) && GST_STATE[m[1]]) return { state: GST_STATE[m[1]], how: "GST number " + m[0] };
  const lower = text.toLowerCase();
  const hits = STATES.filter((s) => new RegExp(`(^|[^a-z])${s.toLowerCase().replace(/[.&]/g, (c) => `\\${c}`)}([^a-z]|$)`).test(lower) || (s === "Jammu & Kashmir" && /jammu and kashmir/.test(lower)));
  if (opts.names !== false && hits.length === 1) return { state: hits[0], how: "state named" };
  if (opts.alias !== false) for (const [re, s] of ALIASES) if (re.test(text)) return { state: s, how: "short form" };
  const pin = /\b([1-8]\d{5})\b/.exec(text)?.[1];
  const ps = pin ? stateFromPin(pin) : null;
  return ps ? { state: ps, how: "PIN " + pin } : null;
}

export function stateFromPin(pin: string): string | null {
  if (/^24471[2-5]/.test(pin)) return "Uttarakhand";   // Jaspur / Kashipur sit inside the 244 (Moradabad) PIN series
  const n = parseInt(pin.slice(0, 3), 10);
  const r = (a: number, b: number) => n >= a && n <= b;
  if (r(110, 110)) return "Delhi";
  if (r(121, 136)) return "Haryana";
  if (n === 160) return "Chandigarh";
  if (r(140, 160)) return "Punjab";
  if (r(171, 177)) return "Himachal Pradesh";
  if (r(180, 194)) return "Jammu & Kashmir";
  if (r(246, 249) || r(262, 263)) return "Uttarakhand";
  if (r(201, 285)) return "Uttar Pradesh";
  if (r(301, 345)) return "Rajasthan";
  if (r(360, 396)) return "Gujarat";
  if (n === 403) return "Goa";
  if (r(400, 445)) return "Maharashtra";
  if (r(450, 488)) return "Madhya Pradesh";
  if (r(490, 497)) return "Chhattisgarh";
  if (r(500, 509)) return "Telangana";
  if (r(515, 535)) return "Andhra Pradesh";
  if (r(560, 591)) return "Karnataka";
  if (r(670, 695)) return "Kerala";
  if (r(600, 643)) return "Tamil Nadu";
  if (r(700, 743)) return "West Bengal";
  if (r(751, 770)) return "Odisha";
  if (r(781, 788)) return "Assam";
  if (r(814, 835)) return "Jharkhand";
  if (r(800, 855)) return "Bihar";
  return null;
}

interface Cand { id: number; name: string; gst_no: string | null; city: string | null; address: string | null }
export interface Found { id: number; name: string; state: string; source: string; evidence: string; address?: string }

/** The address lines after "M/s. Company" on a quotation / PI / invoice, up to the number block. */
function addressBlock(text: string): string {
  const ms = /M\/s\.?\s+([\s\S]{0,400}?)(?:P\.?\s?I\.?\s*No|Quotation\s*No|Invoice\s*No|Kind\s*Attn|\bDated\b|\bRef\b)/i.exec(text);
  if (!ms) return "";
  const ls = ms[1].split("\n").map((x) => x.trim()).filter(Boolean);
  const k = ls.findIndex((x, i) => i > 0 && /^\d/.test(x));
  return k > 0 ? ls.slice(k).join(", ") : "";
}

/**
 * { apply?: boolean, limit?: number, offset?: number, pdf?: boolean }
 * Without apply it only reports what it would set. With apply it saves the state (and the address, only where none is saved) and writes data/undo-states-2026-11-24.json.
 * Order of trust: GST number, invoices' place of supply, the place printed on a quotation, then the address on the PI / quotation PDFs.
 */
export async function fillStates(a: Record<string, unknown>) {
  const apply = a.apply === true;
  const limit = Math.max(1, Math.min(Number(a.limit) || 400, 1500)), offset = Math.max(0, Number(a.offset) || 0);
  const cands = await query<Cand>(
    `SELECT c.id, c.name, c.gst_no, c.city, c.address FROM clients c WHERE NOT c.hidden AND NOT c.not_a_company AND (c.state IS NULL OR c.state='')
       AND EXISTS (SELECT 1 FROM enquiries e WHERE e.client_id=c.id AND e.duplicate_of IS NULL) ORDER BY c.id LIMIT $1 OFFSET $2`, [limit, offset]);
  if (!cands.length) return { candidates: 0, found: [], note: "Nothing left to fill." };
  const ids = cands.map((c) => c.id);
  const found = new Map<number, Found>();
  const put = (c: Cand, state: string, source: string, evidence: string, address?: string) => { if (!found.has(c.id)) found.set(c.id, { id: c.id, name: c.name, state, source, evidence, address }); };

  // 1. the GST number
  for (const c of cands) { const g = (c.gst_no ?? "").trim().toUpperCase(); if (/^\d{2}[A-Z0-9]{13}$/.test(g) && GST_STATE[g.slice(0, 2)]) put(c, GST_STATE[g.slice(0, 2)], "GST number", g); }

  // 2. the place of supply on their invoices (the state the supply went to): the most common one
  const pos = await query<{ client_id: number; st: string; n: number }>(
    `SELECT e.client_id, i.place_of_supply AS st, count(*)::int AS n FROM invoices i JOIN enquiries e ON e.id=i.enquiry_id
     WHERE e.client_id = ANY($1::int[]) AND i.place_of_supply IS NOT NULL AND i.place_of_supply<>'' GROUP BY 1,2 ORDER BY 1, 3 DESC`, [ids]);
  const bestPos = new Map<number, { st: string; n: number }>();
  for (const r of pos) if (!bestPos.has(r.client_id)) bestPos.set(r.client_id, { st: r.st, n: r.n });
  for (const c of cands) { const b = bestPos.get(c.id); if (b && STATES.includes(b.st)) put(c, b.st, "invoices", `place of supply on ${b.n} invoice(s)`); }

  // 3. the place printed on a quotation
  const qp = await query<{ client_id: number; p: string }>(
    `SELECT DISTINCT ON (e.client_id) e.client_id, COALESCE(NULLIF(q.editor->>'addrPlace',''), q.bill_to_place) AS p FROM quotes q JOIN enquiries e ON e.id=q.enquiry_id
     WHERE e.client_id = ANY($1::int[]) AND COALESCE(NULLIF(q.editor->>'addrPlace',''), q.bill_to_place, '') <> '' ORDER BY e.client_id, q.id DESC`, [ids]);
  for (const r of qp) { const c = cands.find((x) => x.id === r.client_id)!; const s = stateFromText(r.p); if (s) put(c, s.state, "quotation", `${r.p.trim()} (${s.how})`); }

  // 4. the address block on their PI / quotation PDFs that are kept here
  if (a.pdf !== false) {
    const files = await query<{ client_id: number; f: string }>(
      `SELECT x.client_id, x.f FROM (
         SELECT e.client_id, q.pdf_url AS f, q.id AS o FROM quotes q JOIN enquiries e ON e.id=q.enquiry_id WHERE e.client_id = ANY($1::int[]) AND q.pdf_url LIKE 'C:%'
         UNION ALL SELECT e.client_id, p.pdf_url, p.id FROM proforma_invoices p JOIN enquiries e ON e.id=p.enquiry_id WHERE e.client_id = ANY($1::int[]) AND p.pdf_url LIKE 'C:%') x ORDER BY x.o DESC`, [ids]);
    const per = new Map<number, string[]>();
    for (const r of files) { if (found.has(r.client_id)) continue; const l = per.get(r.client_id) ?? []; if (l.length < 2 && /\.pdf$/i.test(r.f)) l.push(r.f); per.set(r.client_id, l); }
    for (const [cid, list] of per) {
      const c = cands.find((x) => x.id === cid)!;
      for (const f of list) {
        if (found.has(cid) || !fs.existsSync(f)) continue;
        const text = await extractText(f, "application/pdf", fs.readFileSync(f)).catch(() => "");
        if (!text) continue;
        const addr = addressBlock(text);
        // only the customer's own address block counts (our footer names Gujarat and UP); with no block, only a GST number that is not ours
        const g = [...text.replace(/s+/g, " ").matchAll(/(d{2})[A-Z]{5}d{4}[A-Z]d[A-Z0-9]Z[A-Z0-9]/g)].find((m) => !OWN_GST.test(m[0]) && GST_STATE[m[1]]);
        const s = addr ? stateFromText(addr) : g ? { state: GST_STATE[g[1]], how: "GST number " + g[0] } : null;
        if (s) put(c, s.state, "document", `${s.how}${addr ? ": " + addr.slice(0, 80) : ""}`, addr || undefined);
      }
    }
  }

  // 5. the signature of the mails the client wrote to us (our own address lines, quoted below their text, are cut out first)
  if (a.email !== false) {
    const left = cands.filter((c) => !found.has(c.id));
    if (left.length) {
      const mails = await query<{ client_id: number; b: string }>(
        `SELECT x.client_id, x.b FROM (SELECT e.client_id, left(COALESCE(m.body_text, m.snippet, ''), 5000) AS b, row_number() OVER (PARTITION BY e.client_id ORDER BY m.sent_at DESC) AS rn
           FROM emails m JOIN enquiries e ON e.id=m.enquiry_id WHERE e.client_id = ANY($1::int[]) AND m.direction='in') x WHERE x.rn <= 3`, [left.map((c) => c.id)]);
      const OURS = /ashoka|chandana|kheda|dholka|dhola|mohan nagar|ghaziabad|loni road|block no\.? ?304|marketing@ashokarolls|201007|387560/i;
      const per2 = new Map<number, string[]>();
      for (const r of mails) (per2.get(r.client_id) ?? per2.set(r.client_id, []).get(r.client_id)!).push(r.b);
      const hits: { c: Cand; st: { state: string; how: string } }[] = [];
      for (const [cid, bodies] of per2) {
        const c = cands.find((x) => x.id === cid)!;
        for (const b of bodies) {
          if (found.has(cid)) break;
          const clean = b.split(/\r?\n/).filter((ln) => !OURS.test(ln) && !/^\s*>/.test(ln)).join("\n");
          const st = stateFromText(clean, { alias: false, names: false });   // mail text mentions states for all sorts of reasons: only a GST number or a PIN code counts
          if (st) hits.push({ c, st });
        }
      }
      // a PIN that turns up for three or more different companies is a third party's signature (an agent, an exhibition organiser), not where those companies are
      const seen = new Map<string, Set<number>>();
      for (const h of hits) (seen.get(h.st.how) ?? seen.set(h.st.how, new Set()).get(h.st.how)!).add(h.c.id);
      for (const h of hits) if ((seen.get(h.st.how)?.size ?? 0) <= 2) put(h.c, h.st.state, "email", h.st.how);
    }
  }

  const out = [...found.values()];
  const bySource: Record<string, number> = {}; for (const f of out) bySource[f.source] = (bySource[f.source] ?? 0) + 1;
  if (apply && out.length) {
    const file = path.join(process.cwd(), "..", "data", `undo-states-${"2026-11-24"}.json`);   // built at run time so the bundler does not try to trace it
    const prev = fs.existsSync(file) ? (JSON.parse(fs.readFileSync(file, "utf8")) as unknown[]) : [];
    const old = await query<{ id: number; state: string | null; address: string | null }>("SELECT id, state, address FROM clients WHERE id = ANY($1::int[])", [out.map((x) => x.id)]);
    fs.writeFileSync(file, JSON.stringify([...prev, ...old]));
    for (const f of out) await run("UPDATE clients SET state=$2, address=COALESCE(NULLIF(address,''), $3) WHERE id=$1 AND (state IS NULL OR state='')", [f.id, f.state, f.address ?? null]);
  }
  const sample = ["GST number", "invoices", "quotation", "document", "email"].flatMap((src) => out.filter((x) => x.source === src).slice(0, 10));
  return { applied: apply, candidates: cands.length, filled: out.length, bySource, sample, left: cands.length - out.length };
}
