// A PI that was made first: an order agreed in person (or by phone) between a sales manager and the client, with no enquiry mail and no quotation.
// Upload the PI (or start one here) and the app makes the company, the enquiry (marked "PI first, no quotation") and the PI record, all linked.
import fs from "node:fs";
import path from "node:path";
import { one, query, run } from "./db";
import { clearCache } from "./cache";
import { ATT_DIR } from "./files";
import { extractText } from "./ingest/extract";
import { financialYear } from "./quoteNo";
import { resolveClient } from "./quoteAI";
import { parseGridPi } from "./piGrid";
import { checkTotals, isoOf, numOf, readDocJson, str } from "./docRead";
import { fuzzyCompanies } from "./fuzzy";
import { addPeople, badEmail, readPeople } from "./docPeople";
import { sameNumber } from "./piSame";
import { companyKey, type PiGuess, type PiLine, type PiSaveArgs } from "./piTypes";

export type { PiGuess, PiLine, PiSaveArgs } from "./piTypes";

const num = (s: string | undefined) => { const v = parseFloat(String(s ?? "").replace(/,/g, "")); return Number.isFinite(v) ? v : null; };
const WORKS: [RegExp, PiLine["work"], string][] = [[/grind/i, "grinding", "Grinding"], [/re-?coat|re-?rubber|re-?cover|recover/i, "recoating", "Recoating"], [/repair|shaft change|bearing/i, "repair", "Repair"]];

/** Keeps the uploaded file and reads what it says. Nothing is recorded yet. */
export async function readUploadedPi(name: string, buf: Buffer): Promise<PiGuess> {
  const dir = path.join(ATT_DIR, "pi", new Date().toISOString().slice(0, 7));
  fs.mkdirSync(dir, { recursive: true });
  const safe = name.replace(/[^A-Za-z0-9._ \-()&]+/g, "_").slice(-120);
  const p = path.join(dir, `${Date.now().toString(36)}_${safe}`);
  fs.writeFileSync(p, buf);
  const raw = await extractText(name, /\.pdf$/i.test(name) ? "application/pdf" : "", buf).catch(() => "");
  const text = raw.replace(/\r/g, "");
  const flat = text.replace(/\s+/g, " ");

  // who it is for: after "M/s." up to the first line that starts with a number (the address)
  let company = "", address = "", city = "";
  const ms = /M\/s\.?\s+([\s\S]*?)(?:P\.?\s?I\.?\s*No|Invoice\s*No|\bDated\b)/i.exec(text);
  if (ms) {
    const ls = ms[1].split("\n").map((x) => x.trim()).filter(Boolean);
    const k = ls.findIndex((x, i) => i > 0 && /^\d/.test(x));
    company = (k > 0 ? ls.slice(0, k) : ls.slice(0, 1)).join(" ").replace(/\s+/g, " ").trim();
    address = (k > 0 ? ls.slice(k) : []).join(", ");
    const c = /([A-Za-z][A-Za-z .]+?)\s*[-,]?\s*\d{6}\b/.exec(address);
    city = (c?.[1] ?? "").replace(/^.*,\s*/, "").trim();
  }
  let piNo = (/\bARL[A-Z]*\/[A-Za-z0-9][A-Za-z0-9\/\-]*/.exec(flat)?.[0] ?? /P\.?\s?I\.?\s*No\.?\s*[:\-]?\s*([A-Z0-9][A-Za-z0-9\/\-.]{3,35})/i.exec(flat)?.[1] ?? "").trim();
  const dm = /\b(\d{1,2})[.\/-](\d{1,2})[.\/-](20\d{2})\b/.exec(flat);
  let date = dm && +dm[2] >= 1 && +dm[2] <= 12 ? `${dm[3]}-${dm[2].padStart(2, "0")}-${dm[1].padStart(2, "0")}` : "";

  // the lines: "1. Grinding of Size Press Top Roller / Complete to Size : Dia 845mm X 3700mm FL. / 01 18,750/- 18,750.00"
  const lines: PiLine[] = [];
  const a = text.search(/S\.?\s*No\.?\s+Particulars/i);
  const z = text.search(/Bank Details|\n\s*Total\s/i);
  if (a >= 0) {
    const body = text.slice(a, z > a ? z : undefined).split("\n").map((x) => x.trim()).filter(Boolean).slice(1);
    let cur: string[] = [];
    for (const ln of body) {
      const mm = /(\d{1,3})\s+([\d,]+(?:\.\d+)?)\s*\/-\s+([\d,]+(?:\.\d+)?)\s*$/.exec(ln);
      const isStart = /^\d+\.\s/.test(ln);
      const textPart = (mm ? ln.slice(0, mm.index) : ln).replace(/^\d+\.\s*/, "").trim();
      if (isStart) cur = textPart ? [textPart] : []; else if (textPart) cur.push(textPart);
      if (mm) {
        const desc = cur.join(" ").replace(/\s+/g, " ").trim();
        const dd = /Dia\s*(\d+(?:\.\d+)?)\s*mm\s*X\s*(\d+(?:\.\d+)?)\s*mm/i.exec(desc);
        const rl = /^(?:Grinding|Re-?Coating|Recoating|Repair(?:ing)?|Supply|New)\s+of\s+(.*?)(?:\s+(?:with|Complete)\b|$)/i.exec(desc);
        const co = /with\s+(.+?)\s+coating/i.exec(desc);
        const w = WORKS.find(([r]) => r.test(desc))?.[1] ?? (/\bnew\b/i.test(desc) ? "new" : "");
        lines.push({ description: desc, qty: parseInt(mm[1], 10) || 1, rate: num(mm[2]) ?? 0, amount: num(mm[3]) ?? 0, roller: (rl?.[1] ?? "").replace(/Roller\b/i, "Roll").trim(), coating: co?.[1]?.trim() ?? "", dia: dd ? num(dd[1]) : null, fl: dd ? num(dd[2]) : null, work: w as PiLine["work"] });
        cur = [];
      }
    }
  }
  const basic = num(/(?:^|\n)\s*Total\s+([\d,]+(?:\.\d+)?)/i.exec(text)?.[1]);
  const gm = /(IGST|CGST|SGST)[^\n]*?@\s*(\d+(?:\.\d+)?)\s*%/i.exec(text);
  const grand = num(/Grand\s+Total\s+([\d,]+(?:\.\d+)?)/i.exec(text)?.[1]);

  // the other layout (no "M/s."): fill whatever the first reading did not find
  let gstNo = "", state = "", gPct: number | null = null, gBasic = basic, gGrand = grand, gInter: boolean | null = null, allText = flat;
  if (!company || !lines.length || !date) {
    const g = parseGridPi(text);
    if (g.company && !company) { company = g.company; address = address || g.address; city = city || g.city; }
    if (g.piNo && !piNo) piNo = g.piNo;
    if (g.date && !date) date = g.date;
    gstNo = g.gstNo; state = g.state;
    if (g.lines.length && !lines.length) {
      for (const l of g.lines) {
        const w = WORKS.find(([r]) => r.test(l.description))?.[1] ?? (/\bnew\b/i.test(l.description) ? "new" : "");
        const roller = l.description.replace(/\b(grinding|re-?coating|re-?rubbering|repair(?:ing)?|work|new)\b[\s\S]*$/i, "").trim().toLowerCase().replace(/\b[a-z]/g, (c) => c.toUpperCase());
        const co = /with\s+(.+?)\s+coating/i.exec(l.description)?.[1]?.trim() ?? "";
        lines.push({ ...l, roller, coating: co, work: w as PiLine["work"] });
      }
      gPct = g.gstPct; gBasic = g.basic; gGrand = g.grand; gInter = g.interstate;
    }
    allText = flat;
  }

  // the AI reads the document itself, whatever its layout; what it finds wins, and the pattern readings above fill anything it leaves out
  const ai = await readDocJson<Record<string, unknown>>(name, buf, text, PI_PROMPT);
  let attn = "", poRef = "", poDate = "";
  if (ai.data) {
    const d = ai.data;
    const pick = (a: unknown, b: string) => str(a) || b;
    company = pick(d.company, company); address = pick(d.address, address); city = pick(d.city, city); state = pick(d.state, state);
    gstNo = pick(d.gstNo, gstNo).toUpperCase().replace(/\s+/g, ""); if (/^(09|24)ABNFA7944B/.test(gstNo)) gstNo = "";
    piNo = pick(d.piNo, piNo); date = isoOf(d.date) || date;
    attn = str(d.attn, 80); poRef = str(d.poRef, 60); poDate = isoOf(d.poDate);
    gPct = numOf(d.gstPct) ?? gPct; gBasic = numOf(d.basic) ?? gBasic; gGrand = numOf(d.grand) ?? gGrand; if (typeof d.interstate === "boolean") gInter = d.interstate;
    const al = Array.isArray(d.lines) ? (d.lines as Record<string, unknown>[]) : [];
    const read: PiLine[] = al.map((l) => {
      const description = str(l.description, 800), qty = numOf(l.qty) ?? 1, rate = numOf(l.rate) ?? 0;
      const w = str(l.work).toLowerCase().replace(/-/g, "");
      return { description, qty, rate, per: str(l.per, 30), hsn: str(l.hsn, 20), amount: numOf(l.amount) ?? qty * rate, roller: str(l.roller, 80), coating: str(l.coating, 80), dia: numOf(l.dia), fl: numOf(l.fl), work: (["grinding", "recoating", "repair", "new"].includes(w) ? w : "") as PiLine["work"] };
    }).filter((l) => l.description);
    if (read.length) lines.splice(0, lines.length, ...read);
  }
  const pctRead = num(gm?.[2]) ?? gPct;
  const d = ai.data ?? {};
  const interstate = gInter ?? /IGST/i.test(gm?.[1] ?? "");
  const taxSaid = str(d.taxType, 20).toUpperCase();
  const taxType: PiGuess["taxType"] = /IGST/.test(taxSaid) ? "IGST" : /CGST|SGST/.test(taxSaid) ? "CGST+SGST" : gm ? (/IGST/i.test(gm[1]) ? "IGST" : "CGST+SGST") : ai.data && typeof d.interstate === "boolean" ? (d.interstate ? "IGST" : "CGST+SGST") : "";
  const received = numOf(d.received) || null, balanceRead = numOf(d.balance);
  const warnings = [
    ...(ai.data ? [] : [`The AI could not read this file (${ai.why}). Only the simple reading was used: check every box.`]),
    ...checkTotals(lines, gBasic, gGrand, pctRead),
    ...(balanceRead != null && gGrand != null && Math.abs(gGrand - (received ?? 0) - balanceRead) > 2 ? [`The PI shows Rs ${Math.round(balanceRead).toLocaleString("en-IN")} pending, but the total less the payment received is Rs ${Math.round(gGrand - (received ?? 0)).toLocaleString("en-IN")}.`] : []),
    ...(!company ? ["The company name was not found."] : []), ...(!piNo ? ["The PI number was not found."] : []), ...(!date ? ["The PI date was not found."] : []),
  ];

  // a number that already belongs to something else
  const base = piNo.replace(/-PI\d*$/i, "");
  const cl = base ? await one<{ company: string; quote_no: string }>("SELECT c.name AS company, q.quote_no FROM quotes q JOIN enquiries e ON e.id=q.enquiry_id JOIN clients c ON c.id=e.client_id WHERE lower(regexp_replace(q.quote_no, '-q$', '', 'i'))=lower($1) AND NOT q.is_test LIMIT 1", [base]) : null;
  return {
    path: p, name, company, address, city, state, gstNo, attn, piNo, date, reference: str(d.reference, 90), poRef, poDate,
    work: lines.some((l) => ["grinding", "recoating", "repair"].includes(l.work)) || /re-?coat|grind|repair/i.test(allText) ? "job_work" : "new_roll",
    kinds: [...new Set(lines.map((l) => WORKS.find(([, k]) => k === l.work)?.[2]).filter(Boolean) as string[])].join(" + "),
    unit: "", currency: str(d.currency, 6).toUpperCase().replace(/^RS\.?$/, "INR") || "INR", basic: gBasic, taxType, interstate,
    gstPct: (ai.data ? gPct : null) ?? num(gm?.[2]) ?? gPct ?? 18, gstAmount: numOf(d.gstAmount), otherCharges: numOf(d.otherCharges) || null, grand: gGrand,
    advancePct: numOf(d.advancePct) || null, advanceDue: numOf(d.advanceDue) || null, received, receivedOn: isoOf(d.receivedOn), mode: str(d.mode, 40),
    paymentTerms: str(d.paymentTerms, 300), deliveryTerms: str(d.deliveryTerms, 300), remarks: str(d.remarks, 400),
    bankName: str(d.bankName, 90), bankAccount: str(d.bankAccount, 40), bankIfsc: str(d.bankIfsc, 20), bankBranch: str(d.bankBranch, 90),
    extra: (Array.isArray(d.other) ? (d.other as Record<string, unknown>[]) : []).map((x) => ({ label: str(x.label, 60), value: str(x.value, 300) })).filter((x) => x.label && x.value && !/ashoka|(09|24)ABNFA7944B/i.test(x.value)).slice(0, 20),
    lines, people: await readPeople(d.people, text, company),
    textLen: ai.data ? Math.max(raw.length, 20) : raw.length, warnings, readBy: ai.data ? "ai" : "rules",
    clash: cl && company && companyKey(cl.company) !== companyKey(company) ? { company: cl.company, quoteNo: cl.quote_no } : null,
    sameNo: await sameNumber(piNo),
  };
}

const PI_PROMPT = `This is a Pro-Forma Invoice (PI) issued by Ashoka Rolls LLP (the seller) to a client (the buyer). Read it carefully, whatever its layout, and return ONLY one JSON object with these keys:
"company" (the CLIENT's full name as printed; never Ashoka), "address" (the client's address, all of it, one line), "city", "state" (full Indian state name), "gstNo" (the CLIENT's GSTIN; never Ashoka's, which starts 09ABNFA or 24ABNFA),
"piNo", "date" (PI date as YYYY-MM-DD; dates are written day first, a two-digit year such as 26 means 2026), "attn" (contact person), "reference" (whatever is printed against REF / Reference, for example a delivery note, challan or quotation number, as printed), "poRef" (the client's PO number if printed), "poDate" (YYYY-MM-DD),
"currency" ("INR" unless another currency is printed), "basic" (total before tax), "taxType" ("IGST" or "CGST+SGST"), "gstPct" (total GST percent: CGST 9 + SGST 9 = 18), "interstate" (true if IGST), "gstAmount" (the total tax amount), "otherCharges" (freight, packing or other charges added to the total), "grand" (grand total including tax),
"advancePct" (the advance percent printed, for example 50 for "ADV 50%"), "advanceDue" (an advance amount the PI ASKS to be paid, only if printed as a figure), "received" (an advance or payment already received and shown on the PI as a figure; null if the box is blank or "-"), "receivedOn" (YYYY-MM-DD), "mode" (how it was paid, if printed), "balance" (the pending / balance amount printed),
"paymentTerms" (the payment terms as printed), "deliveryTerms", "remarks" (notes printed on the PI), "bankName", "bankAccount", "bankIfsc", "bankBranch",
"other": array of {"label","value"} for every other filled-in field printed on the PI that has no key here,
"people": every person or email address belonging to the CLIENT printed on the PI, each with "name", "designation", "email", "phone"; never anyone from Ashoka Rolls,
"lines": array, one entry per item, each with "description" (the FULL text of that item as printed, including its size and specification lines), "roller" (the roller's name, e.g. "Size Press Bottom Roll"), "coating", "dia" (mm), "fl" (face length mm), "qty", "rate" (per piece), "per" (the unit printed, e.g. "Each roll"), "hsn", "amount", "work" ("grinding", "recoating", "repair", "new" or "").
Numbers are plain numbers without commas or currency. Use null or "" for anything that is not printed. Never guess.`;

const PI_FIRST_NOTE = "Order agreed verbally between the sales manager and the client. The PI was made directly: no quotation.";

/** The enquiry a PI-first order lives on, made now: company found or made, "no quotation" marked, source and manager kept. */
export async function makePiFirstEnquiry(a: { stage?: string; activity?: string; company: string; city?: string; address?: string; work: "job_work" | "new_roll"; kinds?: string; managerId: number | null; source?: string; date: string; subject: string; userId: number | null; note?: string }) {
  const company = a.company.replace(/^\s*m\/s\.?\s*/i, "").trim();
  if (company.length < 3) throw new Error("Type the company name.");
  const c = await resolveClient(company);
  if (a.city || a.address) await run("UPDATE clients SET city=COALESCE(NULLIF(city,''),$2), address=COALESCE(NULLIF(address,''),$3) WHERE id=$1", [c.id, a.city || null, a.address || null]);
  const fy = financialYear(), tag = `${fy.slice(2, 4)}-${fy.slice(5, 7)}`, prefix = a.work === "new_roll" ? "NR" : "JW";
  const mx = await one<{ n: number }>("SELECT COALESCE(max(substring(ref from '[0-9]+$')::int),0)::int AS n FROM enquiries WHERE ref LIKE $1", [`${prefix}-${tag}/%`]);
  const mxe = await one<{ n: number }>("SELECT COALESCE(max(substring(enquiry_no from '[0-9]+$')::int),0)::int AS n FROM enquiries WHERE enquiry_no LIKE $1", [`AR/ENQ/${fy}/%`]);
  const ref = `${prefix}-${tag}/${String((mx?.n ?? 0) + 1).padStart(4, "0")}`, eno = `AR/ENQ/${fy}/${String((mxe?.n ?? 0) + 1).padStart(4, "0")}`;
  const eDate = /^\d{4}-\d{2}-\d{2}$/.test(a.date) ? a.date : new Date().toISOString().slice(0, 10);
  const e = await one<{ id: number }>(
    `INSERT INTO enquiries (enquiry_no, ref, client_id, enquiry_date, received_at, source, enquiry_type, jobwork_types, subject, sales_manager_id, stage, status, no_enquiry_on_file, remarks)
     VALUES ($1,$2,$3,$4::date,$4::date,$5,$6,$7,$8,$9,$11,'open',true,$10) RETURNING id`,
    [eno, ref, c.id, eDate, (a.source ?? "").trim() || "Verbal (told to sales manager)", a.work === "new_roll" ? "new_roll" : "jobwork", a.work === "job_work" ? (a.kinds || null) : null, a.subject.slice(0, 140), a.managerId, a.note?.trim() || PI_FIRST_NOTE, a.stage ?? "pi"]);
  await run("INSERT INTO activity (enquiry_id, by_user, action, detail) VALUES ($1,$2,$4,$3)", [e!.id, a.userId, `${c.created ? "New company. " : ""}${a.activity ? "No enquiry or quotation was on file." : "Order agreed verbally; the PI came first."}`, a.activity ?? "Enquiry made from a PI (no quotation)"]);
  return { enquiryId: e!.id, clientId: c.id, clientCreated: c.created };
}

/** Records an uploaded PI with all its fields. With no enquiry chosen, the enquiry is made from it. A number another company also uses is allowed:
 *  only a PI of the same company with the same number counts as the same PI (saved again = its revised version). */
export async function recordUploadedPi(a: PiSaveArgs): Promise<{ enquiryId: number; piId: number; created: boolean; clientId: number; contacts: number }> {
  const root = path.resolve(ATT_DIR).toLowerCase() + path.sep;
  const full = path.resolve(a.path || ".");
  if (!a.path || !full.toLowerCase().startsWith(root) || !fs.existsSync(full)) throw new Error("Choose the PI file (or upload it again).");
  const no = a.piNo.trim();
  if (!no) throw new Error("Type the PI number.");
  const isDate = (v: string) => /^\d{4}-\d{2}-\d{2}$/.test(v);
  if (!isDate(a.date)) throw new Error("Pick the PI date.");
  if ((a.received ?? 0) > 0 && !isDate(a.receivedOn)) throw new Error("Pick the date the payment was received.");
  const bad = badEmail(a.people);
  if (bad) throw new Error(`This email address does not look right: ${bad.email}. Correct it or untick it.`);
  const lines = a.lines.filter((l) => l.description.trim() || l.roller.trim()).map((l) => ({ ...l, description: l.description.trim() || l.roller.trim() }));

  let enquiryId = a.enquiryId ?? null, created = false, clientId: number | null = null;
  if (enquiryId) {
    const e = await one<{ client_id: number }>("SELECT client_id FROM enquiries WHERE id=$1 AND duplicate_of IS NULL AND binned_at IS NULL", [enquiryId]);
    if (!e) throw new Error("That enquiry does not exist (or is in the Bin).");
    clientId = e.client_id;
  } else {
    if (a.company.trim().length < 3) throw new Error("Type the company name.");
    const known = (await fuzzyCompanies(a.company, 1))[0];
    if (known && known.score >= 0.95) clientId = known.id;
  }
  const same = await sameNumber(no);
  const mine = same.filter((x) => x.clientId === clientId || (!enquiryId && companyKey(x.company) === companyKey(a.company)));
  if (mine.length && !a.allowDuplicate) throw new Error(`${mine[0].company} already has PI ${no} in the app. Open it, or tick "Save as its revised version".`);

  if (!enquiryId) {
    const made = await makePiFirstEnquiry({ company: a.company, city: a.city, address: a.address, work: a.work, kinds: a.kinds, managerId: a.managerId, source: a.source, date: a.date, subject: lines.length ? `${a.kinds || "Order"}: ${[...new Set(lines.map((l) => l.roller).filter(Boolean))].join(", ") || lines[0].description}` : `Order on PI ${no}`, userId: a.userId });
    enquiryId = made.enquiryId; clientId = made.clientId; created = true;
    let ln = 0;
    for (const l of lines) {
      ln++;
      await run("INSERT INTO enquiry_rolls (enquiry_id, line_no, roll_type, coating, our_coating, qty, dia, fl, price_each, other_spec) VALUES ($1,$2,$3,$4,$4,$5,$6,$7,$8,$9)",
        [enquiryId, ln, l.roller || null, l.coating || null, l.qty || 1, l.dia, l.fl, l.rate || null, l.work === "grinding" ? "Grinding" : l.work === "recoating" ? "Re-coating" : l.work === "repair" ? "Repair" : null]);
    }
  }
  // what the company does not have yet is filled from the PI, only when the PI is of this company (nothing already there is changed)
  const ours = created || (!!a.company.trim() && (await fuzzyCompanies(a.company, 3)).some((x) => x.id === clientId && x.score >= 0.8));
  if (ours) await run("UPDATE clients SET gst_no=COALESCE(NULLIF(gst_no,''),NULLIF($2,'')), address=COALESCE(NULLIF(address,''),NULLIF($3,'')), city=COALESCE(NULLIF(city,''),NULLIF($4,'')), state=COALESCE(NULLIF(state,''),NULLIF($5,'')) WHERE id=$1",
    [clientId, a.gstNo.trim().toUpperCase(), a.address.trim(), a.city.trim(), a.state.trim()]);
  // the same company's number again = the revised version of that PI: the number stays, the revision goes up
  const rev = mine.length ? ((await one<{ n: number | null }>("SELECT max(p.revision)::int AS n FROM proforma_invoices p JOIN enquiries e ON e.id=p.enquiry_id WHERE lower(trim(p.pi_no))=lower($1) AND e.client_id=$2", [no, mine[0].clientId]))?.n ?? 0) + 1 : 0;
  // the quotation and PO it is against (only ones that really belong to this enquiry)
  const quoteId = a.quoteId ? (await one<{ id: number }>("SELECT id FROM quotes WHERE id=$1 AND enquiry_id=$2 AND NOT is_test", [a.quoteId, enquiryId]))?.id ?? null : null;
  let poId = a.poId ? (await one<{ id: number }>("SELECT id FROM purchase_orders WHERE id=$1 AND enquiry_id=$2", [a.poId, enquiryId]))?.id ?? null : null;
  if (!poId && a.poRef.trim()) poId = (await one<{ id: number }>("SELECT id FROM purchase_orders WHERE enquiry_id=$1 AND lower(trim(po_no))=lower($2) ORDER BY id DESC LIMIT 1", [enquiryId, a.poRef.trim()]))?.id ?? null;
  const place = a.unit === "Ahmedabad" ? "ahmedabad|kheda|gujarat" : a.unit === "Ghaziabad" ? "ghaziabad" : null;
  const unitId = place ? (await one<{ id: number }>("SELECT id FROM units WHERE concat_ws(' ', name, address) ~* $1 ORDER BY id LIMIT 1", [place]))?.id ?? null : null;
  const received = (a.received ?? 0) > 0 ? a.received : null;
  const { path: _p, name: _n, ...paper } = a;
  void _p; void _n;
  const keys = ["piNo", "date", "reference", "poRef", "poDate", "work", "kinds", "unit", "company", "gstNo", "address", "city", "state", "attn", "currency", "basic", "taxType", "interstate", "gstPct", "gstAmount", "otherCharges", "grand",
    "advancePct", "advanceDue", "received", "receivedOn", "mode", "paymentTerms", "deliveryTerms", "remarks", "bankName", "bankAccount", "bankIfsc", "bankBranch"] as const;
  const details = { ...Object.fromEntries(keys.map((k) => [k, paper[k]])), extra: a.extra.filter((x) => x.label.trim() && x.value.trim()), lines };
  const pi = await one<{ id: number }>(
    `INSERT INTO proforma_invoices (enquiry_id, pi_no, pi_date, amount, currency, gst_pct, pdf_url, source, revision, quote_id, po_id, unit_id, po_ref, po_date, attn, terms, advance_due, advance_received, advance_date, details_json)
     VALUES ($1,$2,$3::date,$4,$5,$6,$7,'uploaded',$8,$9,$10,$11,$12,$13::date,$14,$15,$16,$17,$18::date,$19) RETURNING id`,
    [enquiryId, no, a.date, a.grand, a.currency || "INR", Number.isFinite(a.gstPct) ? a.gstPct : 18, full, rev, quoteId, poId, unitId, a.poRef.trim() || null, isDate(a.poDate) ? a.poDate : null, a.attn.trim() || null,
      [a.paymentTerms.trim(), a.deliveryTerms.trim()].filter(Boolean).join(" · ") || null, a.advanceDue, received, received ? a.receivedOn : null, JSON.stringify(details)]);
  let k = 0;
  for (const l of lines) { k++; await run("INSERT INTO pi_lines (pi_id, line_no, description, qty, rate, per, hsn) VALUES ($1,$2,$3,$4,$5,$6,$7)", [pi!.id, k, l.description, l.qty || 1, l.rate || 0, l.per?.trim() || "Each", l.hsn?.trim() || null]); }
  await run("INSERT INTO documents (enquiry_id, client_id, kind, name, url) VALUES ($1,$2,'pi',$3,$4)", [enquiryId, clientId, a.name, "file:///" + full.replace(/\\/g, "/")]);
  await run("UPDATE enquiries SET stage=CASE WHEN stage IN ('enquiry','quoted','revised','po') THEN 'pi' ELSE stage END, sales_manager_id=COALESCE(sales_manager_id,$2) WHERE id=$1", [enquiryId, a.managerId]);
  // money already received: recorded once (saving a revision of the same PI does not count it again)
  if (received) {
    const ref = `Advance against PI ${no}`;
    if (!(await one("SELECT 1 AS x FROM payments WHERE enquiry_id=$1 AND reference=$2 AND amount=$3 AND paid_on=$4::date", [enquiryId, ref, received, a.receivedOn])))
      await run("INSERT INTO payments (enquiry_id, paid_on, amount, mode, reference) VALUES ($1,$2::date,$3,$4,$5)", [enquiryId, a.receivedOn, received, a.mode.trim() || "Advance", ref]);
  }
  const contacts = await addPeople(clientId!, enquiryId, a.people, "pi");
  const main = contacts.find((c) => c.email && c.name) ?? contacts.find((c) => c.email);
  if (main) await run("UPDATE enquiries SET contact_id=$2 WHERE id=$1 AND contact_id IS NULL", [enquiryId, main.id]);
  await run("INSERT INTO activity (enquiry_id, by_user, action, detail) VALUES ($1,$2,'PI recorded from an uploaded PDF',$3)", [enquiryId, a.userId, `${no}${a.grand ? ` · Rs ${Math.round(a.grand).toLocaleString("en-IN")}` : ""}${received ? ` · Rs ${Math.round(received).toLocaleString("en-IN")} received` : ""}`]);
  clearCache();
  return { enquiryId: enquiryId!, piId: pi!.id, created, clientId: clientId!, contacts: contacts.length };
}
