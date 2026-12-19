// Reads an uploaded PO (any file) and works out which company, enquiry and quotation it belongs to, from the evidence in it:
// the company name in the text, the quotation number it names, the amount against each quotation (with and without GST), the roller sizes.
// Nothing is saved here: the person confirms the match first.
import { query } from "./db";
import { extractText } from "./ingest/extract";
import { findCandidates, ocrBuffer } from "./chat/docmatch";
import { parseHeader, parseLines, type PoLineRead } from "./poParse";
import { checkTotals, isoOf as aiDate, numOf, readDocJson, str } from "./docRead";
import { fuzzyCompanies } from "./fuzzy";

export interface PoMatch { enquiryId: number; company: string; label: string; quotations: string[]; why: string[]; score: number; otherCompany?: boolean; typ?: string }
export interface PoExtra { delivery_date: string; payment_terms: string; gst_no: string; contact: string; bill_address: string; delivery_address: string; job_card_no: string; challan_in_no: string; challan_in_date: string }
const NO_EXTRA: PoExtra = { delivery_date: "", payment_terms: "", gst_no: "", contact: "", bill_address: "", delivery_address: "", job_card_no: "", challan_in_no: "", challan_in_date: "" };
export interface PoRead {
  extra: PoExtra; billName: string; lines: PoLineRead[]; warnings: string[]; gstPct: number | null; notes: string; textLen: number; readWith: "text" | "vision" | "none"; poNo: string; date: string; value: number | null;
  quoteRef: string; quoteRefDate: string; quoteRefEnquiry: number | null; fileEnquiry: number | null; // the enquiry that already holds this very PO file (made from its mail); our quotation the PO says it is against, and the enquiry holding it (null = not in the app)
  newCompany?: string; // the client named on the PO, when no company in the app has that name
  company: { id: number; name: string } | null; verdict: "likely" | "unclear" | "no_enquiry_on_file"; matches: PoMatch[]; note: string;
  mismatch: { found: string; chosen: string } | null;
}

const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
const STOP = /\b(m\/s|messrs|pvt|private|ltd|limited|llp|the|and|co|company|industries|industry|india)\b/g;
const norm = (x: string) => x.toLowerCase().replace(/&/g, " and ").replace(STOP, " ").replace(/[^a-z0-9]+/g, " ").trim();

/** The company named in the PO: the longest client name that appears in its text. Our own name is never the answer. */
async function companyIn(text: string): Promise<{ id: number; name: string } | null> {
  const hay = " " + norm(text) + " ";
  const rows = await query<{ id: number; name: string; n: number }>(
    "SELECT c.id, c.name, (SELECT count(*)::int FROM enquiries e WHERE e.client_id=c.id AND e.duplicate_of IS NULL) AS n FROM clients c WHERE NOT COALESCE(c.hidden,false) AND c.name !~* 'ashoka' LIMIT 6000");
  let best: { id: number; name: string; score: number } | null = null;
  for (const r of rows) {
    const nm = norm(r.name);
    const toks = nm.split(" ").filter((t) => t.length >= 3);
    if (!nm || nm.length < 5 || !toks.length) continue;
    let score = 0;
    if (hay.includes(" " + nm + " ")) score = 100 + nm.length;
    else if (toks.length >= 2 && toks.every((t) => hay.includes(" " + t + " ") || hay.includes(" " + t))) score = 60 + toks.length * 3;
    if (score && r.n > 0) score += Math.min(r.n, 10) * 0.1;
    if (score && (!best || score > best.score)) best = { id: r.id, name: r.name, score };
  }
  return best ? { id: best.id, name: best.name } : null;
}

const isoOf = (d: string | undefined | null) => {
  const m = /(\d{1,2})[.\/-](\d{1,2})[.\/-](20\d{2}|\d{2})\b/.exec(d ?? "");
  return m && +m[2] >= 1 && +m[2] <= 12 && +m[1] >= 1 && +m[1] <= 31 ? `${m[3].length === 2 ? "20" + m[3] : m[3]}-${m[2].padStart(2, "0")}-${m[1].padStart(2, "0")}` : "";
};
const clip = (v: string | undefined, n = 160) => (v ?? "").replace(/\s+/g, " ").replace(/^[\s:\-.,]+|[\s,;]+$/g, "").slice(0, n);

/** The other order details printed on a PO: best effort, every one can be changed by the person. */
async function details(text: string): Promise<PoExtra> {
  const flat = text.replace(/\s+/g, " ");
  const ours = (await query<{ g: string | null }>("SELECT gst_no AS g FROM units")).map((u) => String(u.g ?? "").toUpperCase());
  const gst = [...flat.toUpperCase().matchAll(/\b\d{2}[A-Z]{5}\d{4}[A-Z][A-Z0-9]Z[A-Z0-9]\b/g)].map((m) => m[0]).find((g) => !ours.includes(g)) ?? "";
  const STOP = /\b(?:GST|GSTIN|Ship|Deliver|Tel|Phone|Mobile|E-?mail|PAN|Kind Attn|Contact|Date|P\.?O\.?)\b/i;
  const after = (re: RegExp) => {
    const m = re.exec(text); if (!m) return "";
    const tail = text.slice(m.index + m[0].length, m.index + m[0].length + 260).replace(/^[\s:\-]+/, "");
    const cut = tail.search(STOP);
    return clip((cut > 6 ? tail.slice(0, cut) : tail).split("\n").slice(0, 3).join(", "), 160);
  };
  return {
    delivery_date: isoOf(/(?:deliver\w*|required\s+by|dispatch)\s*(?:date|schedule|by|on|before)?\s*[:\-]?\s*(\d{1,2}[.\/-]\d{1,2}[.\/-]\d{2,4})/i.exec(flat)?.[1]),
    payment_terms: clip(/payment\s*terms?\s*[:\-]?\s*([^\n]{3,120})/i.exec(text)?.[1] ?? /(\d{1,3}\s*%\s*advance[^.\n]{0,80})/i.exec(flat)?.[1], 120),
    gst_no: gst,
    contact: clip(/(?:kind\s+attn\.?|attention|contact\s+person)\s*[:\-]?\s*([^\n]{3,60})/i.exec(text)?.[1], 60),
    bill_address: after(/(?:bill(?:ed)?\s*to|invoice\s*to|buyer)\s*[:\-]?/i),
    delivery_address: after(/(?:ship(?:ped)?\s*to|deliver(?:y)?\s*(?:address|at|to)|consignee|place of delivery)\s*[:\-]?/i),
    job_card_no: clip(/\bARL\/\d{2}-\d{2}\/\d+\b/i.exec(flat)?.[0] ?? /job\s*card(?:\s*no\.?)?\s*[:\-.]?\s*([A-Z0-9][A-Za-z0-9\/\-]{2,25})/i.exec(flat)?.[1], 30),
    challan_in_no: clip(/challan\s*(?:no\.?|number)\s*[:\-.]?\s*([A-Z0-9][A-Za-z0-9\/\-]{1,25})/i.exec(flat)?.[1], 30),
    challan_in_date: isoOf(/challan\s*(?:date|dt\.?)\s*[:\-]?\s*(\d{1,2}[.\/-]\d{1,2}[.\/-]\d{2,4})/i.exec(flat)?.[1]),
  };
}

const num = (v: string | undefined) => { const x = parseFloat(String(v ?? "").replace(/,/g, "")); return Number.isFinite(x) ? x : null; };

const PO_PROMPT = `This is a Purchase Order (or job order / work order) sent by a client to Ashoka Rolls LLP. Ashoka Rolls is the SUPPLIER; the company that issued the order is the client. Read it carefully, whatever its layout, and return ONLY one JSON object with these keys:
"company" (the client's full name; never Ashoka), "billName" (the buyer name to bill, as printed), "billAddress", "deliveryAddress" (consignee / ship to), "gstNo" (the CLIENT's GSTIN; never Ashoka's, which starts 09ABNFA or 24ABNFA), "contact" (person and phone),
"poNo" (the order / voucher number), "date" (YYYY-MM-DD; dates are written day first; a two-digit year such as 26 means 2026), "deliveryDate" (YYYY-MM-DD), "paymentTerms", "deliveryTerms",
"quotationNo" (OUR quotation number the order refers to, exactly as printed), "quotationDate" (YYYY-MM-DD),
"jobCardNo", "challanNo", "challanDate" (YYYY-MM-DD), "gstPct" (total GST percent), "basic" (total before GST), "value" (grand total of the order including GST), "notes" (special conditions in one or two sentences),
"lines": array, one entry per item, each with "description" (the FULL item text as printed, including size and specification lines), "roller" (the roller's name, e.g. "Felt Roll"), "work" (exactly one of "New roll", "Re-coating", "Grinding", "Repair", or ""), "dia" (mm), "fl" (face length mm), "qty", "rate" (per piece), "hsn".
Numbers are plain numbers without commas or currency. Use null or "" for anything that is not printed. Never guess.`;

export async function readPo(name: string, buf: Buffer, hintClientId: number | null): Promise<PoRead> {
  let text = (await extractText(name, /\.pdf$/i.test(name) ? "application/pdf" : "", buf).catch(() => "")).replace(/\r/g, "");
  let readWith: PoRead["readWith"] = text.trim().length >= 40 ? "text" : "none";
  if (readWith === "none") { const t = await ocrBuffer(buf, name).catch(() => ""); if (t.trim().length >= 20) { text = t; readWith = "vision"; } }
  const flat = text.replace(/\s+/g, " ");
  const head = readWith === "none" ? null : parseHeader(text);
  let lines = readWith === "none" ? [] : parseLines(text);

  const poNo0 = (/\b(?:P\.?\s?O\.?|Purchase\s+Order|Job\s+Order|Work\s+Order|Order)\s*(?:No\.?|Number|#)\s*[:\-.]?\s*([A-Z0-9][A-Za-z0-9\/\-_.]{2,30})/i.exec(flat)?.[1] ?? "").replace(/[.,]+$/, "");
  const dm = /(?:date|dated)\s*[:\-]?\s*(\d{1,2})[.\/-](\d{1,2})[.\/-](20\d{2}|\d{2})\b/i.exec(flat) ?? /\b(\d{1,2})[.\/-](\d{1,2})[.\/-](20\d{2})\b/.exec(flat);
  const dt = /\b(\d{1,2})(?:st|nd|rd|th)?[\s-]+([A-Za-z]{3})[a-z]*[\s,.-]+(20\d{2})\b/.exec(flat);
  let date0 = "";
  if (dm && +dm[2] >= 1 && +dm[2] <= 12) date0 = `${dm[3].length === 2 ? "20" + dm[3] : dm[3]}-${dm[2].padStart(2, "0")}-${dm[1].padStart(2, "0")}`;
  else if (dt && MONTHS.indexOf(dt[2].toLowerCase()) >= 0) date0 = `${dt[3]}-${String(MONTHS.indexOf(dt[2].toLowerCase()) + 1).padStart(2, "0")}-${dt[1].padStart(2, "0")}`;
  let poNo = head?.poNo || poNo0;
  let date = head?.date || date0;
  // the value: the largest amount on a "total" line
  let value: number | null = null;
  for (const m of text.matchAll(/(?:grand\s+total|total\s+amount|net\s+amount|order\s+value|total\s+value|\btotal\b)[^\d\n]{0,25}((?:rs\.?|inr|₹)?\s*[\d,]{4,}(?:\.\d{1,2})?)/gi)) { const v = num(m[1].replace(/[^\d.,]/g, "")); if (v && (!value || v > value)) value = v; }

  // the AI reads the document itself, whatever its layout (a photo or a scan too); what it finds wins, the readings above fill what it leaves out
  const ai = await readDocJson<Record<string, unknown>>(name, buf, text, PO_PROMPT);
  const d = ai.data;
  if (d) {
    poNo = str(d.poNo, 80) || poNo; date = aiDate(d.date) || date; value = numOf(d.value) ?? value;
    const al = Array.isArray(d.lines) ? (d.lines as Record<string, unknown>[]) : [];
    const s = (v: unknown) => (numOf(v) == null ? "" : String(numOf(v)));
    const read = al.map((l) => ({ description: str(l.description, 900), roller: str(l.roller, 80), work: ["New roll", "Re-coating", "Grinding", "Repair"].includes(str(l.work)) ? str(l.work) : "", dia: s(l.dia), fl: s(l.fl), qty: s(l.qty) || "1", rate: s(l.rate), hsn: str(l.hsn, 12) })).filter((l) => l.description || l.roller);
    if (read.length) lines = read;
    if (readWith === "none") readWith = "vision";
  }
  // the words to match on: the file's own text, or (for a photo / scan) what the AI read in it
  if (text.trim().length < 40 && d) text = [str(d.company), str(d.billName), poNo, ...lines.map((l) => `${l.description} ${l.dia && l.fl ? `${l.dia} x ${l.fl}` : ""}`), value ?? "", numOf(d.basic) ?? ""].join("\n");

  let detected = readWith === "none" ? null : await companyIn(text);
  const named = d ? str(d.company) || str(d.billName) : "";
  let newCompany = "";
  if (named) { const f = (await fuzzyCompanies(named, 1))[0]; if (f && f.score >= 0.8) detected = { id: f.id, name: f.name }; else newCompany = named; }
  const hint = hintClientId ? (await query<{ id: number; name: string }>("SELECT id, name FROM clients WHERE id=$1", [hintClientId]))[0] ?? null : null;
  const company = detected ?? hint;
  const mismatch = detected && hint && detected.id !== hint.id ? { found: detected.name, chosen: hint.name } : null;

  const matches: PoMatch[] = [];
  let verdict: PoRead["verdict"] = "no_enquiry_on_file";
  if (readWith !== "none" || company) {
    const r = (await findCandidates({ client_id: company?.id, text: text.slice(0, 20000), amount: value ?? undefined }).catch(() => null)) as null | {
      verdict?: PoRead["verdict"]; candidates?: { enquiry_id: number; enquiry_no: string | null; work: string; stage: string | null; rolls: string[]; quotations: string[]; score: number; why: string[] }[];
      matches_in_other_companies?: { enquiry_id: number; company: string; enquiry_no: string | null; why: string }[];
    };
    if (r && !("error" in r)) {
      verdict = r.verdict ?? "no_enquiry_on_file";
      for (const c of (r.candidates ?? []).slice(0, 3)) matches.push({ enquiryId: c.enquiry_id, company: company?.name ?? "", label: [c.work, c.rolls.slice(0, 2).join(", ")].filter(Boolean).join(" · "), quotations: c.quotations, why: c.why, score: c.score, typ: /^new roll/i.test(c.work) ? "new_roll" : "jobwork" });
      if (!company || verdict !== "likely") for (const o of (r.matches_in_other_companies ?? []).slice(0, 3)) {
        if (matches.some((m) => m.enquiryId === o.enquiry_id)) continue;
        matches.push({ enquiryId: o.enquiry_id, company: o.company, label: o.why, quotations: [], why: [o.why], score: 0, otherCompany: true });
      }
      if (!company && matches.length && verdict === "no_enquiry_on_file") verdict = "unclear";
    }
  }
  // an enquiry that already holds this very file (made from the client's PO mail) is where it belongs
  let fileEnquiry: number | null = null;
  if (company && name.length >= 8) {
    const own = (await query<{ enquiry_id: number; work: string | null }>(
      "SELECT d.enquiry_id, e.enquiry_type AS work FROM documents d JOIN enquiries e ON e.id=d.enquiry_id WHERE e.client_id=$1 AND e.duplicate_of IS NULL AND lower(d.name)=lower($2) ORDER BY d.id DESC LIMIT 1", [company.id, name]))[0];
    if (own) {
      fileEnquiry = own.enquiry_id;
      const at = matches.findIndex((m) => m.enquiryId === own.enquiry_id);
      const m: PoMatch = at >= 0 ? matches.splice(at, 1)[0] : { enquiryId: own.enquiry_id, company: company.name, label: "Enquiry made from this PO", quotations: [], why: [], score: 90, typ: /new/i.test(own.work ?? "") ? "new_roll" : "jobwork" };
      m.why = ["this PO file is already on it", ...m.why];
      matches.unshift(m);
      verdict = "likely";
    }
  }
  // the quotation the PO itself names: the surest match there is
  const quoteRef = (d ? str(d.quotationNo, 80) : "") || (/quotation\s*(?:no\.?|number|ref(?:erence)?\.?)\s*[:\-.]?\s*([A-Z0-9][A-Z0-9\/\-&]*\d[A-Z0-9]*)/i.exec(flat)?.[1] ?? "");
  const quoteRefDate = (d ? aiDate(d.quotationDate) : "") || "";
  let quoteRefEnquiry: number | null = null;
  const key = (v: string) => v.toUpperCase().replace(/[^A-Z0-9]/g, "");
  if (key(quoteRef).length >= 3) {
    const tail = key(quoteRef.split("/").slice(-2).join("/"));   // year and serial, for a number typed a little differently
    const hit = (await query<{ enquiry_id: number; client_id: number; company: string; work: string | null }>(
      `SELECT e.id AS enquiry_id, e.client_id, c.name AS company, e.enquiry_type AS work FROM quotes q JOIN enquiries e ON e.id=q.enquiry_id JOIN clients c ON c.id=e.client_id
       WHERE NOT q.is_test AND (regexp_replace(upper(q.quote_no),'[^A-Z0-9]','','g')=$1 OR (e.client_id=$2 AND length($3)>=7 AND regexp_replace(upper(q.quote_no),'[^A-Z0-9]','','g') LIKE '%'||$3))
       ORDER BY q.revision DESC, q.id DESC LIMIT 1`, [key(quoteRef), company?.id ?? 0, tail]))[0];
    if (hit) {
      quoteRefEnquiry = hit.enquiry_id;
      const at = matches.findIndex((m) => m.enquiryId === hit.enquiry_id);
      const m: PoMatch = at >= 0 ? matches.splice(at, 1)[0] : { enquiryId: hit.enquiry_id, company: hit.company, label: `Quotation ${quoteRef}`, quotations: [], why: [], score: 100, typ: /new/i.test(hit.work ?? "") ? "new_roll" : "jobwork", otherCompany: !!company && company.id !== hit.client_id };
      m.why = ["the PO names this quotation", ...m.why];
      matches.unshift(m);
      verdict = "likely";
    } else if (verdict === "likely" && !fileEnquiry) verdict = "unclear";   // it names a quotation we do not have: nothing is picked for the person
  }
  const extra0 = readWith === "none" ? NO_EXTRA : await details(text).catch(() => NO_EXTRA);
  const base: PoExtra = { ...extra0, bill_address: head?.billAddress || extra0.bill_address, delivery_address: head?.shipAddress || extra0.delivery_address, contact: head?.contactPhone || extra0.contact };
  const pick = (k: string, was: string) => (d ? str(d[k], 400) : "") || was;
  const extra: PoExtra = {
    delivery_date: (d ? aiDate(d.deliveryDate) : "") || base.delivery_date, payment_terms: pick("paymentTerms", base.payment_terms), gst_no: pick("gstNo", base.gst_no), contact: pick("contact", base.contact),
    bill_address: pick("billAddress", base.bill_address), delivery_address: pick("deliveryAddress", base.delivery_address), job_card_no: pick("jobCardNo", base.job_card_no), challan_in_no: pick("challanNo", base.challan_in_no),
    challan_in_date: (d ? aiDate(d.challanDate) : "") || base.challan_in_date,
  };
  const gstPct = (d ? numOf(d.gstPct) : null) ?? head?.gstPct ?? null;
  const warnings = [
    ...(d ? [] : [`The AI could not read this file (${ai.why}). Only the simple reading was used: check every box.`]),
    ...(d ? checkTotals(lines.map((l) => ({ qty: numOf(l.qty) ?? 0, rate: numOf(l.rate) ?? 0 })), numOf(d.basic), value, gstPct) : []),
    ...(d && !poNo ? ["The PO number was not found."] : []),
  ];
  const note = readWith === "none"
    ? "I could not read the words in this file (it is a photo or a scan, and reading those needs the AI credit). Pick the company yourself."
    : !company && !matches.length ? "I read the PO but could not tell which company it is for. Pick it yourself." : "";
  const delivery = (d ? str(d.deliveryTerms, 300) : "") || head?.deliveryTerms || "";
  return { quoteRef, quoteRefDate, quoteRefEnquiry, fileEnquiry, newCompany, warnings, extra, billName: (d ? str(d.billName, 200) || str(d.company, 200) : "") || head?.billName || "", lines, gstPct, notes: [delivery ? `Delivery: ${delivery}` : "", d ? str(d.notes, 300) : ""].filter(Boolean).join(" · "), textLen: text.length, readWith, poNo, date, value, company, verdict, matches, note, mismatch };
}
