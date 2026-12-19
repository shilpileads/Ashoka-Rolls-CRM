// "Make a PI" from the client's own papers: a PO, drawings, a photo of a note. Each file is read, the answers are put together,
// and nothing is saved here: the person checks every box first. A price is only ever taken from the paper, never worked out.
import { extractText } from "./ingest/extract";
import { isoOf, numOf, readDocJson, str } from "./docRead";
import { linkOptions } from "./piLink";
import { fuzzyCompanies } from "./fuzzy";
import { query } from "./db";
import type { OrderDetail, PiGuess, PiLinkOptions, PiLine } from "./piTypes";
import { orderDetails } from "./orderDetail";

export interface ReadLine { description: string; roller: string; work: string; dia: string; fl: string; qty: string; rate: string }
export interface ReadFile { name: string; type: "po" | "challan" | "drawing" | "other"; why: string }
export interface PiFilesRead {
  files: ReadFile[]; company: string; work: "job_work" | "new_roll"; subject: string; poNo: string; poDate: string; gstNo: string; address: string;
  contact: string; paymentTerms: string; value: string; challanNo: string; challanDate: string; ourGst: string; refs: string[]; declared: number; lines: ReadLine[]; warnings: string[];
}

const PROMPT = `This file was given to Ashoka Rolls LLP (a maker and re-coater of industrial rollers) by or about a client, so that a proforma invoice can be made.
Read it, whatever its layout, and return ONLY one JSON object with these keys:
"docType": "po" (a purchase order, job order or work order), "challan" (a delivery challan, gate pass or returnable material challan sending rollers or parts), "drawing" (an engineering drawing or sketch of a part) or "other".
"poNo" is the client's order number wherever it is written, also on a challan or drawing ("Against order No", "PO ref", "W.O. No").
"declaredValue": only on a challan, the total approximate value of the goods written on it, before tax (a number), else null.
"ourUnit": which Ashoka Rolls works the paper is addressed to: "Ghaziabad" (GSTIN 09ABNFA...), "Kheda" (GSTIN 24ABNFA..., Gujarat) or "".
"ourRefs": an array of Ashoka Rolls' own quotation or proforma invoice numbers printed anywhere (like ARLLP/XXXX/2026-27/M073 or M073-PI with its year, also written as "your quotation ref"), else [].
"challanNo" and "challanDate" (YYYY-MM-DD): only on a challan or where a challan number is printed. A challan's "value" and item values are declared values of the goods, not prices: on a challan give "value" and every "rate" as null, and "poNo" only if the client's order number is printed on it.
"company": the CLIENT's name (the one ordering; never Ashoka Rolls). A person who drew a drawing is not a company. Use "" when no client company is printed.
"poNo", "date" (YYYY-MM-DD; dates are written day first), "gstNo" (the client's GSTIN, never Ashoka's which starts 09ABNFA or 24ABNFA), "billAddress", "contact" (person and phone or email), "paymentTerms",
"value": the order's grand total including tax, only for a PO.
"lines": one entry per item (on a drawing: one per part shown), each with "description" (a PO: the full item text as printed. A drawing: one line saying the part's name, diameter x face length, material and covering as printed),
"roller" (the part's name, e.g. "Felt Roll"), "work" (exactly one of "New roll", "Re-coating", "Grinding", "Repair", or ""), "dia" (finished outside diameter, mm), "fl" (face length, mm), "qty", "rate" (price of ONE piece, only if printed).
Numbers are plain numbers without commas or currency. Use null or "" for anything that is not printed. Never guess.`;

export async function readForPi(files: { name: string; buf: Buffer }[]): Promise<PiFilesRead> {
  const read = await Promise.all(files.map(async (f) => {
    const text = (await extractText(f.name, /\.pdf$/i.test(f.name) ? "application/pdf" : "", f.buf).catch(() => "")).replace(/\r/g, "");
    const ai = await readDocJson<Record<string, unknown>>(f.name, f.buf, text, PROMPT);
    return { name: f.name, d: ai.data, why: ai.why };
  }));
  const typeOf = (d: Record<string, unknown> | null): ReadFile["type"] => (d?.docType === "po" ? "po" : d?.docType === "challan" ? "challan" : d?.docType === "drawing" ? "drawing" : "other");
  const out: PiFilesRead = {
    files: read.map((r) => ({ name: r.name, type: typeOf(r.d), why: r.why })), company: "", work: "job_work", subject: "", poNo: "", poDate: "", gstNo: "", address: "",
    contact: "", paymentTerms: "", value: "", challanNo: "", challanDate: "", ourGst: "", refs: [], declared: 0, lines: [], warnings: read.filter((r) => !r.d).map((r) => `${r.name} could not be read (${r.why}). It is still attached: type the details.`),
  };
  // the PO says what was ordered; without one the rows come from the challan, else the drawings
  const byType = (t: ReadFile["type"]) => read.filter((r) => r.d && typeOf(r.d) === t);
  const pos = byType("po"), challans = byType("challan"), drawings = byType("drawing"), ordered = [...pos, ...challans, ...drawings, ...byType("other")];
  const first = (k: string, n = 300) => { for (const r of ordered) { const v = str(r.d![k], n); if (v) return v; } return ""; };
  out.company = first("company", 120); out.gstNo = first("gstNo", 20).toUpperCase(); out.address = first("billAddress", 300); out.contact = first("contact", 120);
  const po = pos[0]?.d;
  out.poNo = str(po?.poNo, 80) || first("poNo", 80); // a challan often carries the order number too
  if (po) { out.poDate = isoOf(po.date); out.paymentTerms = str(po.paymentTerms, 200); out.value = String(numOf(po.value) ?? ""); }
  const n = (v: unknown) => (numOf(v) == null ? "" : String(numOf(v)));
  const lineSource = [pos, challans, drawings, ordered].find((g) => g.some((r) => Array.isArray(r.d!.lines) && (r.d!.lines as unknown[]).length)) ?? [];
  out.challanNo = first("challanNo", 80); out.challanDate = isoOf(challans[0]?.d?.challanDate) || isoOf(first("challanDate", 20));
  out.lines = lineSource.flatMap((r) => (Array.isArray(r.d!.lines) ? (r.d!.lines as Record<string, unknown>[]) : []).map((l) => ({
    description: str(l.description, 900), roller: str(l.roller, 80), work: ["New roll", "Re-coating", "Grinding", "Repair"].includes(str(l.work)) ? str(l.work) : "",
    dia: n(l.dia), fl: n(l.fl), qty: n(l.qty) || "1", rate: r.d!.docType === "challan" ? "" : n(l.rate),
  }))).filter((l) => l.description || l.roller).slice(0, 40);
  const works = [...new Set(out.lines.map((l) => l.work).filter(Boolean))];
  out.work = works.length && works.every((w) => w === "New roll") ? "new_roll" : works.length ? "job_work" : pos.length || challans.length ? "job_work" : "new_roll";
  const names = [...new Set(out.lines.map((l) => l.roller || l.description.slice(0, 50)))].join(", ");
  out.subject = names ? `${works.join(" + ") || "Order"}: ${names}`.slice(0, 140) : "";
  // the works it was sent to, as the first digits of that unit's GST number
  const unit = first("ourUnit", 40);
  out.ourGst = /ghaziabad/i.test(unit) ? "09" : /kheda|gujarat|ahmedabad/i.test(unit) ? "24" : "";
  const declared = numOf(challans[0]?.d?.declaredValue);
  out.declared = declared ?? 0;
  if (declared) out.warnings.push(`The challan values the rollers at Rs ${Math.round(declared).toLocaleString("en-IN")}. That is what the rollers themselves are worth, for transport. It is not your price, so the PI does not use it.`);
  out.refs = [...new Set(read.flatMap((r) => (Array.isArray(r.d?.ourRefs) ? (r.d!.ourRefs as unknown[]).map((x) => str(x, 80)).filter(Boolean) : [])))].slice(0, 8);
  if (pos.length > 1) out.warnings.push("More than one PO was chosen: only the first is saved as the PO, the rest are attached.");
  if (out.lines.length && !out.lines.some((l) => +l.rate > 0)) out.warnings.push("No price is printed on the files: type the rates on the next screen.");
  if (!out.company) out.warnings.push("No company name is printed on the files: type it.");
  return out;
}

const WORK: Record<string, PiLine["work"]> = { "New roll": "new", "Re-coating": "recoating", Grinding: "grinding", Repair: "repair" };

// "Natraj Electrocasting Pvt. Limited" and "NATRAJ ELECTRO CASTING PVT LTD" are one company: spaces, dots and Pvt/Ltd do not count
const squash = (s: string) => s.toLowerCase().replace(/&/g, "and").replace(/\b(m\/s|messrs|pvt|private|ltd|limited|llp|co|company)\b/g, " ").replace(/[^a-z0-9]+/g, "");
async function companyNamed(name: string): Promise<string | null> {
  const want = squash(name);
  if (want.length >= 4) {
    const rows = await query<{ name: string; n: number }>("SELECT c.name, (SELECT count(*)::int FROM enquiries e WHERE e.client_id=c.id AND e.duplicate_of IS NULL) AS n FROM clients c WHERE NOT COALESCE(c.hidden,false)");
    const same = rows.filter((r) => squash(r.name) === want).sort((a, b) => b.n - a.n)[0];
    if (same) return same.name;
  }
  const near = (await fuzzyCompanies(name, 1))[0];
  return near && near.score >= 0.8 ? near.name : null;
}

/** The enquiries these papers could belong to (the same matching as an uploaded PI). `company` is the name the app already has. */
export async function matchForPi(a: { company: string; poNo: string; value: string; lines: ReadLine[]; challanNo?: string; gstNo?: string; refs?: string[] }): Promise<PiLinkOptions & { company?: string; details?: Record<number, OrderDetail> }> {
  // our quotation or PI numbers printed on the paper, as "2026-27/M073"
  const refs = (a.refs ?? []).flatMap((r) => { const m = /(\d{4}-\d{2})\s*\/\s*([A-Z]{0,3}\d{2,5})/i.exec(r); return m ? [`${m[1]}/${m[2]}($|[^0-9])`] : []; });
  // only this company's own enquiries are offered: the same roller size at another company is never its order
  // the company: by its name, else by its GST number, else by one of our numbers on the paper
  const gst = (a.gstNo ?? "").trim().toUpperCase();
  let name = a.company.trim().length >= 3 ? await companyNamed(a.company) : null;
  const only = (r: { name: string }[]) => (r.length === 1 ? r[0].name : null);
  if (!name && gst.length === 15 && !/ABNFA7944B/.test(gst)) name = only(await query<{ name: string }>(
    `SELECT DISTINCT c.name FROM clients c LEFT JOIN enquiries e ON e.client_id=c.id LEFT JOIN purchase_orders o ON o.enquiry_id=e.id
     WHERE (upper(c.gst_no)=$1 OR upper(o.gst_no)=$1) AND NOT COALESCE(c.hidden,false) LIMIT 2`, [gst]));
  if (!name && refs.length) name = only(await query<{ name: string }>(
    `SELECT DISTINCT c.name FROM enquiries e JOIN clients c ON c.id=e.client_id WHERE EXISTS (SELECT 1 FROM quotes q WHERE q.enquiry_id=e.id AND NOT q.is_test AND q.quote_no ~* ANY($1::text[]))
       OR EXISTS (SELECT 1 FROM proforma_invoices p WHERE p.enquiry_id=e.id AND p.pi_no ~* ANY($1::text[])) LIMIT 2`, [refs]));
  if (!name) return { options: [], suggested: null };
  const lines = a.lines.map((l) => ({ description: l.description, qty: +l.qty || 1, rate: +l.rate || 0, amount: (+l.qty || 1) * (+l.rate || 0), roller: l.roller, coating: "", dia: +l.dia || null, fl: +l.fl || null, work: WORK[l.work] ?? "", per: "Each", hsn: "" }));
  const guess = { company: name, poRef: a.poNo, reference: "", city: "", state: "", address: "", gstNo: "", piNo: "", date: "", currency: "INR", grand: +a.value || null, basic: null, lines, people: [], extra: [] } as unknown as PiGuess;
  const m = await linkOptions(guess).catch((): PiLinkOptions => ({ options: [], suggested: null }));
  const options = m.options.filter((o) => o.company === name);
  // an order of this company carrying the same PO or challan number comes first
  const same = await query<{ id: number; why: string; label: string; date: string }>(
    `SELECT e.id, concat_ws(', ', CASE WHEN EXISTS (SELECT 1 FROM purchase_orders o WHERE o.enquiry_id=e.id AND $2<>'' AND lower(trim(o.po_no))=lower($2)) THEN 'same PO number' END,
        CASE WHEN $3<>'' AND (EXISTS (SELECT 1 FROM jobcards j WHERE j.enquiry_id=e.id AND lower(trim(j.challan_in_no))=lower($3)) OR EXISTS (SELECT 1 FROM purchase_orders o WHERE o.enquiry_id=e.id AND lower(trim(o.challan_in_no))=lower($3))) THEN 'same challan number' END,
        CASE WHEN EXISTS (SELECT 1 FROM quotes q WHERE q.enquiry_id=e.id AND NOT q.is_test AND q.quote_no ~* ANY($4::text[])) THEN 'same quotation number' END,
        CASE WHEN EXISTS (SELECT 1 FROM proforma_invoices p WHERE p.enquiry_id=e.id AND p.pi_no ~* ANY($4::text[])) THEN 'same PI number' END) AS why,
        CASE WHEN e.enquiry_type='new_roll' THEN 'New roll' ELSE COALESCE(e.jobwork_types,'Job work') END AS label, e.enquiry_date::text AS date
     FROM enquiries e JOIN clients c ON c.id=e.client_id WHERE c.name=$1 AND e.duplicate_of IS NULL`, [name, a.poNo.trim(), (a.challanNo ?? "").trim(), refs]);
  const hits = same.filter((s) => s.why);
  const all = [...hits.map((h) => ({ ...(options.find((o) => o.enquiryId === h.id) ?? { enquiryId: h.id, company: name, label: h.label, date: h.date }), why: h.why })), ...options.filter((o) => !hits.some((h) => h.id === o.enquiryId))].slice(0, 4) as PiLinkOptions["options"];
  const suggested = hits[0]?.id ?? (options.some((o) => o.enquiryId === m.suggested) ? m.suggested : null);
  return { company: name, options: all, suggested, details: await orderDetails(all.map((o) => o.enquiryId), a.poNo) };
}
