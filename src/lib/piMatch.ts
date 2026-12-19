// Which enquiry and quotation an uploaded PI belongs to. Each roll on the PI is compared with the rolls of the company's enquiries and quotations:
// roller, type of work, size and rate (and the quotation number the PI number is built on). The app suggests one, or a new enquiry, and the person decides.
// Nothing is saved here.
import { query } from "./db";
import { fuzzyCompanies } from "./fuzzy";
import { describeLine } from "./poParse";
import type { PiGuess } from "./uploadedPi";

export interface Side { from: string; roller: string; work: string; size: string; qty: number | null; rate: number | null }
export interface LineCompare { found: Side | null; same: { roller: boolean | null; work: boolean | null; size: boolean | null; rate: boolean | null } }
export interface PiMatch {
  enquiryId: number; company: string; label: string; date: string; quotes: { id: number; label: string }[]; quoteId: number | null;
  compare: LineCompare[]; why: string[]; score: number; strong: boolean; otherCompany?: boolean;
}
export interface PiMatchResult { company: string | null; lines: Side[]; matches: PiMatch[]; suggest: { enquiryId: number | null; text: string } }

const short = (n: string) => n.replace(/\s*\(outside app.*$/i, "").split("/").pop() ?? n;
const WORK: Record<string, string> = { grinding: "Grinding", recoating: "Re-coating", repair: "Repair", new: "New roll" };
const workOf = (t: string | null | undefined) => { const x = String(t ?? ""); return /re-?coat|re-?rubber|re-?cover/i.test(x) ? "Re-coating" : /grind/i.test(x) ? "Grinding" : /repair|journal|bearing change|shaft change/i.test(x) ? "Repair" : /\bnew\b/i.test(x) ? "New roll" : ""; };
const nameKey = (s: string) => s.toLowerCase().replace(/\b(new|rolls?|rollers?|work|the|of|for)\b/g, " ").replace(/[^a-z0-9]+/g, " ").trim();
const sameRoller = (a: string, b: string) => { const x = nameKey(a), y = nameKey(b); if (!x || !y) return null; const p = x.split(" "), q = new Set(y.split(" ")); const hit = p.filter((w) => q.has(w)).length; return x === y || hit / Math.max(p.length, q.size) >= 0.75; };
/** "Size Press Roll" is the "Size Press Bottom Roll" when the paper gives no size: every word of the shorter name is in the longer one. */
const within = (a: string, b: string) => { const x = nameKey(a).split(" ").filter(Boolean), y = nameKey(b).split(" ").filter(Boolean); const [s, l] = x.length <= y.length ? [x, y] : [y, x]; return s.length >= 2 && s.every((w) => l.includes(w)); };
const sizeText = (d: number | null | undefined, f: number | null | undefined) => (d && f ? `${Math.round(d * 10) / 10} x ${Math.round(f * 10) / 10}` : "");

interface Cand { from: string; roller: string; work: string; dia: number | null; fl: number | null; qty: number | null; rate: number | null; quoteId: number | null }

export async function matchPi(g: PiGuess, opts: { include?: number[]; docs?: boolean } = {}): Promise<PiMatchResult> {
  const mine: (Cand & { text: string })[] = g.lines.map((l) => ({ from: "This PI", roller: l.roller || describeLine(l.description).roller, work: WORK[l.work] ?? workOf(l.description), dia: l.dia, fl: l.fl, qty: l.qty, rate: l.rate, quoteId: null, text: l.description }));
  const side = (c: Cand): Side => ({ from: c.from, roller: c.roller, work: c.work, size: sizeText(c.dia, c.fl), qty: c.qty, rate: c.rate });
  const top = g.company ? (await fuzzyCompanies(g.company, 1))[0] : undefined;
  const company = top && top.score >= 0.7 ? top : undefined;

  // the quotation the PI number is built on
  const base = g.piNo.trim().replace(/[-\s]*PI[-\s]*\d*$/i, "");
  const numbered = /M\s?\d{2,4}$/i.test(base)
    ? await query<{ id: number; enquiry_id: number; client_id: number }>("SELECT q.id, q.enquiry_id, e.client_id FROM quotes q JOIN enquiries e ON e.id=q.enquiry_id WHERE lower(regexp_replace(q.quote_no, '\\s*\\(outside app.*$', ''))=lower($1) AND NOT q.is_test AND e.duplicate_of IS NULL ORDER BY q.revision DESC, q.id DESC", [base]) : [];

  const sizes = mine.filter((l) => l.dia && l.fl);
  // the company's enquiries; and, when the company is not known, any enquiry that has a roll of exactly these sizes
  const ens = await query<{ id: number; client_id: number; company: string; subject: string | null; typ: string; jw: string | null; d: string | null }>(
    `SELECT e.id, e.client_id, c.name AS company, e.subject, e.enquiry_type AS typ, e.jobwork_types AS jw, e.enquiry_date::text AS d
     FROM enquiries e JOIN clients c ON c.id=e.client_id
     WHERE e.duplicate_of IS NULL AND e.binned_at IS NULL AND (
       e.client_id=$1 OR e.id = ANY($2::int[]) OR ($1::int IS NULL AND EXISTS (SELECT 1 FROM enquiry_rolls r, unnest($3::float8[], $4::float8[]) s(d,f) WHERE r.enquiry_id=e.id AND abs(r.dia-s.d)<=2 AND abs(r.fl-s.f)<=2)))
     ORDER BY e.enquiry_date DESC NULLS LAST, e.id DESC LIMIT 400`,
    [company?.id ?? null, [...numbered.map((n) => n.enquiry_id), ...(opts.include ?? [])], sizes.map((l) => l.dia), sizes.map((l) => l.fl)]);
  const ids = ens.map((e) => e.id);
  const rolls = ids.length ? await query<{ enquiry_id: number; roll_type: string | null; dia: number | null; fl: number | null; qty: number | null; price: number | null; spec: string | null; wk: string | null }>(
    "SELECT enquiry_id, roll_type, dia::float8 AS dia, fl::float8 AS fl, qty::float8 AS qty, price_each::float8 AS price, other_spec AS spec, work_kind AS wk FROM enquiry_rolls WHERE enquiry_id = ANY($1::int[]) ORDER BY line_no", [ids]) : [];
  const qs = ids.length ? await query<{ id: number; enquiry_id: number; quote_no: string; revision: number; subtotal: number; d: string | null }>(
    "SELECT id, enquiry_id, quote_no, revision, subtotal::float8 AS subtotal, quote_date::text AS d FROM quotes WHERE enquiry_id = ANY($1::int[]) AND NOT is_test AND status<>'superseded' ORDER BY revision DESC, id DESC", [ids]) : [];
  const qls = qs.length ? await query<{ quote_id: number; description: string; qty: number | null; rate: number | null; dia: number | null; fl: number | null }>(
    "SELECT l.quote_id, l.description, l.qty::float8 AS qty, l.unit_price::float8 AS rate, r.dia::float8 AS dia, r.fl::float8 AS fl FROM quote_lines l LEFT JOIN enquiry_rolls r ON r.id=l.roll_id WHERE l.quote_id = ANY($1::int[]) ORDER BY l.line_no", [qs.map((q) => q.id)]) : [];

  // what the purchase orders and proforma invoices of these enquiries say about the rolls
  const orders = opts.docs && ids.length ? await query<{ enquiry_id: number; src: string; description: string | null; roller: string | null; work: string | null; dia: number | null; fl: number | null; qty: number | null; rate: number | null }>(
    `SELECT o.enquiry_id, 'PO ' || COALESCE(o.po_no,'') AS src, l.description, l.roller, l.work, l.dia::float8 AS dia, l.fl::float8 AS fl, l.qty::float8 AS qty, l.rate::float8 AS rate FROM po_lines l JOIN purchase_orders o ON o.id=l.po_id WHERE o.enquiry_id = ANY($1::int[])
     UNION ALL SELECT p.enquiry_id, 'PI ' || COALESCE(p.pi_no,''), l.description, NULL, NULL, NULL, NULL, l.qty::float8, l.rate::float8 FROM pi_lines l JOIN proforma_invoices p ON p.id=l.pi_id WHERE p.enquiry_id = ANY($1::int[])`, [ids]) : [];

  const matches: PiMatch[] = [];
  for (const e of ens) {
    const eq = qs.filter((q) => q.enquiry_id === e.id);
    const cands: Cand[] = [];
    for (const q of eq) for (const l of qls.filter((x) => x.quote_id === q.id)) {
      const d = describeLine(l.description);
      if (!l.rate && !l.dia && !d.dia) continue;
      cands.push({ from: `Quotation ${short(q.quote_no)}${q.revision > 0 ? ` Rev ${q.revision}` : ""}`, roller: d.roller, work: workOf(l.description) || d.work, dia: l.dia ?? (d.dia ? +d.dia : null), fl: l.fl ?? (d.fl ? +d.fl : null), qty: l.qty, rate: l.rate || null, quoteId: q.id });
    }
    for (const r of rolls.filter((x) => x.enquiry_id === e.id))
      cands.push({ from: "Enquiry", roller: r.roll_type ?? "", work: e.typ === "new_roll" || r.wk === "new_roll" ? "New roll" : workOf(r.spec) || workOf(e.jw) || workOf(e.subject), dia: r.dia, fl: r.fl, qty: r.qty, rate: r.price || null, quoteId: null });
    for (const o of orders.filter((x) => x.enquiry_id === e.id)) {
      const d = describeLine(o.description ?? "");
      cands.push({ from: o.src.trim(), roller: o.roller || d.roller, work: workOf(o.work) || workOf(o.description) || d.work, dia: o.dia ?? (d.dia ? +d.dia : null), fl: o.fl ?? (d.fl ? +d.fl : null), qty: o.qty, rate: o.rate || null, quoteId: null });
    }
    if (!cands.length) cands.push({ from: "Enquiry", roller: "", work: e.typ === "new_roll" ? "New roll" : workOf(e.jw) || workOf(e.subject), dia: null, fl: null, qty: null, rate: null, quoteId: null });

    let score = 0, strong = false; const why: string[] = []; let quoteId: number | null = null;
    const compare: LineCompare[] = mine.map((p) => {
      let best: { c: Cand; s: number; same: LineCompare["same"] } | null = null;
      for (const c of cands) {
        const same = {
          size: p.dia && p.fl && c.dia && c.fl ? Math.abs(p.dia - c.dia) <= 2 && Math.abs(p.fl - c.fl) <= 2 : null,
          roller: opts.docs && !(p.dia && p.fl) && within(p.roller, c.roller) ? true : sameRoller(p.roller, c.roller), work: p.work && c.work ? p.work === c.work : null,
          rate: p.rate && c.rate ? Math.abs(p.rate - c.rate) / p.rate <= 0.01 : null,
        };
        const s = (same.size ? 50 : 0) + (same.roller ? 25 : 0) + (same.work ? 10 : 0) + (same.rate ? 30 : 0) + (c.quoteId ? 2 : 0);
        if (!best || s > best.s) best = { c, s, same };
      }
      if (!best) return { found: null, same: { roller: null, work: null, size: null, rate: null } };
      score += best.s;
      if ((best.same.size && (best.same.roller || best.same.work || best.same.rate)) || (best.same.rate && best.same.roller)) { strong = true; if (best.c.quoteId && quoteId == null) quoteId = best.c.quoteId; }
      const hit = (Object.entries(best.same) as [string, boolean | null][]).filter(([, v]) => v).map(([k]) => (k === "work" ? "type of work" : k));
      if (hit.length) why.push(`same ${hit.join(", ")}`);
      return { found: side(best.c), same: best.same };
    });
    score = mine.length ? score / mine.length : 0;
    const num = numbered.find((n) => n.enquiry_id === e.id);
    const other = !!company && e.client_id !== company.id;
    if (num) { score += other ? 15 : 150; why.unshift(other ? "the quotation with this number belongs to another company: check" : "the PI number is built on its quotation number"); quoteId = num.id; strong = strong || !other; }
    if (e.d && Date.now() - new Date(e.d).getTime() < 120 * 86_400_000) score += 6;
    matches.push({
      enquiryId: e.id, company: e.company, date: e.d ?? "", label: [e.typ === "new_roll" ? "New roll" : e.jw || "Job work", e.subject?.slice(0, 70)].filter(Boolean).join(" · "),
      quotes: eq.map((q) => ({ id: q.id, label: `${short(q.quote_no)}${q.revision > 0 ? ` Rev ${q.revision}` : ""} · ₹${Math.round(q.subtotal).toLocaleString("en-IN")} ex GST` })),
      quoteId: quoteId ?? eq[0]?.id ?? null, compare, why: [...new Set(why)], score, strong, otherCompany: other || !company,
    });
  }
  matches.sort((a, b) => Number(b.strong) - Number(a.strong) || b.score - a.score || b.date.localeCompare(a.date));
  const best = matches[0], second = matches[1];
  const sizeList = sizes.map((l) => sizeText(l.dia, l.fl)).join(", ");
  const suggest: PiMatchResult["suggest"] = best && best.strong && !best.otherCompany
    ? { enquiryId: best.enquiryId, text: `Option A: ${best.why.join("; ")}.${second?.strong && best.score - second.score < 10 ? " Option B is almost as close: compare the two." : ""}` }
    : best && best.strong
      ? { enquiryId: null, text: "An enquiry of another company has matching details. Check Option A before deciding; otherwise make a new enquiry." }
      : { enquiryId: null, text: `Make a new enquiry: no earlier enquiry or quotation of ${company?.name ?? "this company"} has ${sizeList ? `this roller size (${sizeList})` : "matching roller details"}.${best ? " The closest ones are shown for comparison." : ""}` };
  const shown = [...matches.slice(0, 3), ...matches.slice(3).filter((m) => opts.include?.includes(m.enquiryId))];
  return { company: company?.name ?? null, lines: mine.map(side), matches: shown, suggest };
}
