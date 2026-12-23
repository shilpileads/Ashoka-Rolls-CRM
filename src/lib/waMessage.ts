"use server";
import { usdFmt } from "./currency";
import { printWork } from "./quoteLines";
import { one, query } from "./db";

type QRow = {
  id: number; enquiry_id: number; quote_no: string; revision: number; quote_date: string; client: string; bill_to_name: string | null;
  validity: string | null; delivery: string | null; rate_terms: string | null; payment_terms: string | null; extra_terms: string | null; gst_terms: string | null;
};
type LRow = { description: string; qty: number; unit_price: number };

const inr = (v: number) => "₹" + Math.round(v).toLocaleString("en-IN");
const price = (v: number, usd?: boolean) => (usd ? usdFmt(v) : inr(v));
const dmy = (d: string) => new Date(d + "T00:00:00").toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric" });
const nz = (s: string | null | undefined) => (s ?? "").toLowerCase().replace(/mm|[^a-z0-9]/g, "");
const title = (d: string) => (d.split("\n")[0] ?? "").replace(/\s+/g, " ").trim();
const grab = (d: string, re: RegExp) => re.exec(d)?.[1]?.trim() ?? null;
const size = (d: string) => { const m = /Dia\s*([\d.]+)\s*[xX×]\s*([\d.]+)/i.exec(d); return m ? `${m[1]} x ${m[2]}` : null; };
const spec = (d: string) => ({
  size: size(d), bearing: grab(d, /Bearing No\.?\s*:\s*([^\n]+)/i), centre: grab(d, /Bearing Cent(?:er|re)\.?\s*:\s*([^\n]+)/i), shell: grab(d, /Shell Thickness\s*:\s*([^\n]+)/i),
  coating: grab(d, /Coating Thickness\s*:\s*([^\n]+)/i),
});

/** The lines of one printed roll: "Label : value" lines keyed by their label, and plain lines (the first, the heading, is left out). */
function lineMap(desc: string) {
  const kv = new Map<string, string>(), label = new Map<string, string>(), text: string[] = [];
  desc.split("\n").map((x) => x.trim()).filter(Boolean).slice(1).forEach((l) => {
    const m = /^([^:]{2,40}?)\s*[.:]*\s*:\s*(.+)$/.exec(l);
    if (m && !/^manufactur/i.test(m[1])) { const k = nz(m[1]); kv.set(k, m[2].replace(/\.$/, "").trim()); label.set(k, m[1].replace(/\.$/, "").trim()); } else text.push(l);
  });
  return { kv, label, text };
}

/** What changed between the last two saved costings of this enquiry, when the newer one was made after the previous quotation: the coating, its rate, the thickness, the sizes and the totals. */
async function costingChanges(enquiryId: number, prevQuoteId: number): Promise<string[]> {
  const out: string[] = [];
  const vs = await query<{ roll_id: number | null; inputs: Record<string, unknown>; result: Record<string, unknown>; created_at: string; after: boolean }>(
    `SELECT v.roll_id, v.inputs, v.result, v.created_at::text AS created_at, (v.created_at > (SELECT COALESCE(q.created_at, now()) FROM quotes q WHERE q.id=$2)) AS after
     FROM costing_versions v WHERE v.enquiry_id=$1 ORDER BY v.created_at, v.id`, [enquiryId, prevQuoteId]).catch(() => []);
  const rolls = [...new Set(vs.map((v) => v.roll_id ?? 0))];
  for (const rid of rolls) {
    const mine = vs.filter((v) => (v.roll_id ?? 0) === rid);
    const b = mine[mine.length - 1], a = mine[mine.length - 2];
    if (!a || !b || !b.after) continue;
    const num = (x: unknown) => (typeof x === "number" ? x : x == null || x === "" ? null : Number(x));
    const txt = (x: unknown) => (x == null ? "" : String(x).trim());
    const pairs: [string, unknown, unknown, "t" | "n" | "rs"][] = [
      ["Coating", a.result.coating, b.result.coating, "t"], ["Coating rate (per sq cm)", a.result.coatRate, b.result.coatRate, "rs"], ["Coating thickness (mm)", a.result.coatThk, b.result.coatThk, "n"],
      ["Hardness", a.result.hardness, b.result.hardness, "t"], ["Pipe OD (mm)", a.result.od, b.result.od, "n"], ["Pipe wall (mm)", a.result.pt, b.result.pt, "n"], ["Shaft OD (mm)", a.result.shaftOd, b.result.shaftOd, "n"],
      ["Costing price", a.result.total, b.result.total, "rs"], ["Final price", a.inputs.finalPrice, b.inputs.finalPrice, "rs"],
    ];
    for (const [k, x, y, t] of pairs) {
      if (t === "t") { if (txt(x) && txt(y) && txt(x) !== txt(y)) out.push(`${k}: ${txt(x)} → ${txt(y)}`); continue; }
      const nx = num(x), ny = num(y);
      if (nx != null && ny != null && Math.round(nx * 100) !== Math.round(ny * 100)) out.push(`${k}: ${t === "rs" ? (k.includes("rate") ? `Rs ${nx}` : inr(nx)) : nx} → ${t === "rs" ? (k.includes("rate") ? `Rs ${ny}` : inr(ny)) : ny}`);
    }
  }
  return out;
}

/** What is different between the version before and this one, in plain short points. Worked out from the saved quotations, not guessed. */
async function changes(cur: QRow, prev: QRow): Promise<string[]> {
  const out: string[] = [];
  const lines = (id: number) => printWork(id);
  const [a, b] = [await lines(prev.id), await lines(cur.id)];
  const n = Math.min(a.length, b.length);
  // one short list per roll; if every roll changed in the same way it is said once
  const per: string[][] = [];
  for (let i = 0; i < n; i++) {
    const it: string[] = [];
    if (a[i].qty !== b[i].qty) it.push(`Qty ${a[i].qty} → ${b[i].qty}`);
    if (a[i].usd !== b[i].usd || Math.round(a[i].unit_price) !== Math.round(b[i].unit_price)) it.push(`Price ${price(a[i].unit_price, a[i].usd)} → ${price(b[i].unit_price, b[i].usd)} each`);
    const pa = lineMap(a[i].description), pb = lineMap(b[i].description);
    const added: string[] = [], removed: string[] = [];
    for (const [k, nv] of pb.kv) { const ov = pa.kv.get(k); if (ov === undefined) added.push(`${pb.label.get(k)} ${nv}`); else if (nz(ov) !== nz(nv)) it.push(`${pb.label.get(k)} ${ov} → ${nv}`); }
    for (const [k, ov] of pa.kv) if (!pb.kv.has(k)) removed.push(`${pa.label.get(k)} ${ov}`);
    const tAdd = pb.text.filter((t) => !pa.text.some((x) => nz(x) === nz(t))), tDel = pa.text.filter((t) => !pb.text.some((x) => nz(x) === nz(t)));
    if (tAdd.length === 1 && tDel.length === 1) it.push(`Note: "${tDel[0]}" → "${tAdd[0]}"`);
    else { added.push(...tAdd); removed.push(...tDel); }
    it.unshift(...added.map((x) => `Added: ${x}`));
    it.push(...removed.map((x) => `Removed: ${x}`));
    if (title(a[i].description) !== title(b[i].description) && title(a[i].description) && title(b[i].description)) it.push(`Heading: ${title(b[i].description)}`);
    per.push(it);
  }
  // what every roll shares is said once; what is particular to a roll goes under that roll
  const common = per.length > 1 ? per[0].filter((x) => per.every((y) => y.includes(x))) : [];
  if (common.length) { out.push("§Both rolls"); out.push(...common.map((x) => `  ${x}`)); }
  per.forEach((it, i) => { const mine = it.filter((x) => !common.includes(x)); if (mine.length) { out.push(b.length > 1 ? `§Roll ${i + 1}${size(b[i].description) ? ` (${size(b[i].description)})` : ""}` : "§This roll"); out.push(...mine.map((x) => `  ${x}`)); } });
  for (let i = n; i < b.length; i++) out.push(`Added: ${title(b[i].description)}${size(b[i].description) ? ` ${size(b[i].description)}` : ""} · ${b[i].qty} no @ ${price(b[i].unit_price, b[i].usd)}`);
  for (let i = n; i < a.length; i++) out.push(`Removed: ${title(a[i].description)}`);
  const terms: [string, string | null, string | null][] = [
    ["Validity", prev.validity, cur.validity], ["Delivery", prev.delivery, cur.delivery], ["Rate", prev.rate_terms, cur.rate_terms],
    ["Payment", prev.payment_terms, cur.payment_terms], ["GST", prev.gst_terms, cur.gst_terms], ["Extra term", prev.extra_terms, cur.extra_terms],
  ];
  // only a real change: both versions have the term and the words differ (an older version that never stored a term is not a change)
  for (const [k, x, y] of terms) if ((x ?? "").trim() && (y ?? "").trim() && nz(x) !== nz(y)) out.push(`${k}: ${(x ?? "").trim()} → ${(y ?? "").trim()}`);
  if ((prev.bill_to_name ?? "").trim() && (cur.bill_to_name ?? "").trim() && nz(prev.bill_to_name) !== nz(cur.bill_to_name)) out.push(`Addressed to: ${cur.bill_to_name}`);
  return out;
}

/**
 * The rate / cost break-up for the sales manager and the MD (never for the client): the note "how this price was arrived at" when the quotation was made directly,
 * else the saved costing of each roll of the enquiry (pipe, hub, shaft, machining, coating rate, margin; or the re-coating rate for job work).
 */
async function breakup(cur: QRow): Promise<string[]> {
  const note = (await one<{ n: string | null }>("SELECT internal_notes AS n FROM quotes WHERE id=$1", [cur.id]))?.n?.trim() ?? "";
  if (note) return note.split("\n").map((x) => x.trimEnd()).filter((x, i) => !(i === 0 && /^how this price/i.test(x)) && x.trim());
  const vs = await query<{ roll_id: number | null; kind: string | null; inputs: Record<string, unknown>; result: Record<string, unknown>; final_price: number | null; total: number | null }>(
    `SELECT DISTINCT ON (COALESCE(v.roll_id,0), COALESCE((v.inputs->>'line')::int,0)) v.roll_id, v.kind, v.inputs, v.result, v.final_price::float8 AS final_price, v.total::float8 AS total
     FROM costing_versions v WHERE v.enquiry_id=$1 ORDER BY COALESCE(v.roll_id,0), COALESCE((v.inputs->>'line')::int,0), v.created_at DESC, v.id DESC`, [cur.enquiry_id]).catch(() => []);
  const out: string[] = [];
  const num = (x: unknown) => (typeof x === "number" ? x : x == null || x === "" ? null : Number(x));
  const rate = (x: unknown, unit: string) => { const v = num(x); return v == null || !isFinite(v) ? "" : ` (Rs ${v}${unit})`; };
  for (const v of vs) {
    const r = v.result ?? {}, i = v.inputs ?? {};
    const roller = String((r.line as { roller?: string } | undefined)?.roller ?? "Roll"), sz = i.dia && i.fl ? ` ${i.dia} x ${i.fl}` : "";
    const parts = (r.parts as { key: string; label: string; value: number }[] | undefined) ?? [];
    const bits = parts.map((p) => {
      const val = num(p.value) ?? 0;
      const extra = p.key === "pipe" ? rate(r.pipeRate, "/kg") : p.key === "casting" ? rate(r.hubRate, "/kg") : p.key === "shaft" ? rate(r.shaftRate, "/kg")
        : p.key === "coating" || p.key === "recoating" ? `${rate(r.coatRate, "/sq cm")}${r.coatThk ? ` ${r.coatThk} mm` : ""}` : p.key === "margin" ? ` (${r.marginPct ?? i.marginPct}%)` : "";
      return `${p.key === "margin" ? "Value addition" : p.label} ${inr(val)}${extra}`;
    });
    const tot = num(r.total) ?? v.total, fin = v.final_price ?? num(i.finalPrice);
    out.push(`${roller}${sz}: ${bits.join(" · ")}${tot != null ? ` · Costing ${inr(tot)}` : ""}${fin != null ? ` · Final ${inr(fin)}` : ""}`);
  }
  return out;
}

/**
 * The WhatsApp message for the sales manager or the MD:
 *   Company - Revised (or Corrected) quotation, revision number
 *   quotation number and date
 *   PDF link
 *   What changed
 */
export async function waText(quoteId: number, who: "md" | "mgr", link: string): Promise<string> {
  // "Corrected" when the reason given for the revision talks about a mistake; otherwise "Revised"
  const why = (await one<{ r: string | null }>("SELECT revision_reason AS r FROM quotes WHERE id=$1", [quoteId]))?.r ?? "";
  const kind: "revised" | "corrected" = /correct|mistake|wrong|error|typo|incorrect|galat/i.test(why) ? "corrected" : "revised";
  const cur = await one<QRow>(
    `SELECT q.id, q.enquiry_id, q.quote_no, q.revision, COALESCE(q.quote_date, current_date)::text AS quote_date, c.name AS client, q.bill_to_name,
            q.validity, q.delivery, q.rate_terms, q.payment_terms, q.extra_terms, q.gst_terms
     FROM quotes q JOIN enquiries e ON e.id=q.enquiry_id JOIN clients c ON c.id=e.client_id WHERE q.id=$1`, [quoteId]);
  if (!cur) return link;
  const prev = await one<QRow>(
    `SELECT q.id, q.enquiry_id, q.quote_no, q.revision, COALESCE(q.quote_date, current_date)::text AS quote_date, c.name AS client, q.bill_to_name,
            q.validity, q.delivery, q.rate_terms, q.payment_terms, q.extra_terms, q.gst_terms
     FROM quotes q JOIN enquiries e ON e.id=q.enquiry_id JOIN clients c ON c.id=e.client_id
     WHERE q.enquiry_id=$1 AND NOT q.is_test AND q.id<>$2 AND (q.revision, q.id) < ($3, $2) ORDER BY q.revision DESC, q.id DESC LIMIT 1`, [cur.enquiry_id, cur.id, cur.revision]);
  const company = cur.bill_to_name?.trim() || cur.client;
  const head = prev || cur.revision > 0
    ? `*${company}* - ${kind === "corrected" ? "Corrected" : "Revised"} quotation (revision ${cur.revision})`
    : `*${company}* - New quotation`;
  // type of work and type of roller, from the enquiry (its roll lines), else from the quotation's own headings
  const en = await one<{ typ: string | null; jw: string | null; rolls: string | null }>(
    `SELECT e.enquiry_type AS typ, e.jobwork_types AS jw, (SELECT string_agg(DISTINCT r.roll_type, ', ') FROM enquiry_rolls r WHERE r.enquiry_id=e.id AND r.roll_type IS NOT NULL) AS rolls FROM enquiries e WHERE e.id=$1`, [cur.enquiry_id]);
  const heads = (await query<{ description: string }>("SELECT description FROM quote_lines WHERE quote_id=$1 AND NOT (qty=0 AND unit_price=0) ORDER BY line_no", [cur.id])).map((x) => title(x.description));
  const work = en?.typ === "new_roll" ? "New roll" : en?.typ === "jobwork" ? `Jobwork${en.jw ? ` (${en.jw})` : ""}` : /re-?coat/i.test(heads.join(" ")) ? "Re-coating" : /grind/i.test(heads.join(" ")) ? "Grinding" : /repair/i.test(heads.join(" ")) ? "Repair" : /^new/i.test(heads[0] ?? "") ? "New roll" : "";
  const fromHeads = heads.map((h) => /^new\s+(.+?)\s+with\b/i.exec(h)?.[1] ?? /^(?:re-?coating|grinding|repair) of\s+(.+?)(?:\s+with\b|$)/i.exec(h)?.[1] ?? "").filter(Boolean).filter((x, i, a) => a.indexOf(x) === i).join(", ");
  const roller = fromHeads || en?.rolls || "";   // the roller named on the quotation itself first (the enquiry's own word for it can be a different roller)
  const lines = [head, `${cur.quote_no} · dated ${dmy(cur.quote_date)}`, ...(work || roller ? [`Work: ${[work, roller].filter(Boolean).join(" · ")}`] : []), `PDF: ${link}`];
  if (prev) {
    const ch = await changes(cur, prev);
    const cc = await costingChanges(cur.enquiry_id, prev.id);
    if (cc.length) ch.unshift("§Costing revised", ...cc.map((x) => `  ${x}`));
    lines.push("", "What changed:", ...(ch.length ? ch.map((x) => (x.startsWith("§") ? x.slice(1) + ":" : x.startsWith("  ") ? `  • ${x.trim()}` : `• ${x}`)) : ["• Nothing in the price or terms; re-issued"]));
  } else {
    const l = await printWork(cur.id);
    lines.push("", ...l.slice(0, 4).map((x, i) => `${i + 1}. ${x.heading ? x.heading.replace(/\s*\(budgetary\)\s*$/i, "") : `${title(x.description)}${size(x.description) ? ` ${size(x.description)}` : ""}`} · ${x.qty} no @ ${price(x.unit_price, x.usd)}`));
    if (l.length > 4) lines.push(`(+${l.length - 4} more)`);
    if (!l[0]?.usd) lines.push("(GST 18% extra)");
  }
  const bk = await breakup(cur);
  if (bk.length) lines.push("", "Rate breakup (internal, not for the client):", ...bk);
  if (who === "md") lines.push("", "Please approve (reply OK).");
  return lines.join("\n");
}
