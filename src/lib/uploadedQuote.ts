// Records a quotation that was made OUTSIDE the app (a sales manager's own PDF): the file is kept, read for its number / date / total / company, and then
// recorded as a sent quotation on an existing enquiry, or on a new enquiry made from it ("no enquiry on file, made on the basis of the quotation").
import fs from "node:fs";
import path from "node:path";
import { one, query, run } from "./db";
import { clearCache } from "./cache";
import { ATT_DIR } from "./files";
import { extractText } from "./ingest/extract";
import { parseQuoteHead } from "./quoteFromText";
import { financialYear, noBase } from "./quoteNo";
import { resolveClient } from "./quoteAI";

const MONTHS = ["january", "february", "march", "april", "may", "june", "july", "august", "september", "october", "november", "december"];

export interface QuoteGuess { path: string; name: string; company: string; quoteNo: string; date: string; total: number | null; work: "new_roll" | "job_work" | ""; manager: string; textLen: number }

/** Keeps the uploaded file and reads what it says. Nothing is recorded yet. */
export async function readUploadedQuote(name: string, buf: Buffer): Promise<QuoteGuess> {
  const dir = path.join(ATT_DIR, "quotes", new Date().toISOString().slice(0, 7));
  fs.mkdirSync(dir, { recursive: true });
  const safe = name.replace(/[^A-Za-z0-9._ \-()]+/g, "_").slice(-120);
  const p = path.join(dir, `${Date.now().toString(36)}_${safe}`);
  fs.writeFileSync(p, buf);
  const raw = await extractText(name, /\.pdf$/i.test(name) ? "application/pdf" : "", buf).catch(() => "");
  const t = raw.replace(/\s+/g, " ");
  const qno = (t.match(/ARLLP\/[A-Z]\/Q-\d+\/\d{2}-\d{2}/i)?.[0] ?? t.match(/ARLLP\/[A-Za-z0-9]+\/\d{4}-\d{2}\/\s?[A-Za-z]*\d+(?:-Q\b)?/i)?.[0] ?? t.match(/\b[A-Z]{2,8}(?:\/[A-Za-z0-9\-]+){2,4}/)?.[0] ?? t.match(/(?:quotation|offer|quote)\s*(?:no\.?|number)\s*[:\-]?\s*([A-Z0-9][A-Za-z0-9\/\-. ]{3,28})/i)?.[1] ?? "").replace(/\s+/g, "").replace(/^Dated/i, "").replace(/[.,]+$/, "");
  const dm = t.match(/(\d{1,2})\s+([A-Za-z]+),?\s+(20\d{2})/); const mi = dm ? MONTHS.indexOf(dm[2].toLowerCase()) : -1;
  const dn = t.match(/\b(\d{1,2})[.\/-](\d{1,2})[.\/-](20\d{2})\b/);
  const date = dm && mi >= 0 ? `${dm[3]}-${String(mi + 1).padStart(2, "0")}-${dm[1].padStart(2, "0")}` : dn && +dn[2] >= 1 && +dn[2] <= 12 ? `${dn[3]}-${dn[2].padStart(2, "0")}-${dn[1].padStart(2, "0")}` : "";
  const rupee = [...t.matchAll(/\b(\d{1,3})\s+([\d,]{4,})\s*\/-\s*Each/gi)].reduce((s, x) => s + parseInt(x[1], 10) * parseInt(x[2].replace(/,/g, ""), 10), 0);
  const eachAmt = [...t.matchAll(/\b0*(\d{1,3})\s+Rs[.,\s]*(\d[\d,\s]*\d)(?:\.\d{1,2})?\s*(?:\/-)?\s*Each/gi)].reduce((s2, x) => s2 + parseInt(x[1], 10) * parseInt(x[2].replace(/\D/g, ""), 10), 0);
  const grand = t.match(/(?:grand\s+)?total[^0-9]{0,25}(?:rs\.?|inr|₹)?\s*([\d,]{4,}(?:\.\d{1,2})?)/i)?.[1];
  const total = rupee || eachAmt || (grand ? parseFloat(grand.replace(/,/g, "")) : null);
  const head = parseQuoteHead(raw);
  const work = /re-?coat|recoat|re-?rubber|grind|repair|re-?cover|job\s*work/i.test(t) ? "job_work" : /\bnew\b[^.]{0,40}\broll|manufactur/i.test(t) ? "new_roll" : "";
  return { path: p, name, company: (head.name ?? "").replace(/^\s*m\/s\.?\s*/i, "").trim(), quoteNo: qno, date, total: Number.isFinite(total as number) && total ? total : null, work, manager: "", textLen: raw.length };
}

/** Companies and their enquiries that match a typed name, for the pick list. */
export async function findForCompany(name: string) {
  const n = name.replace(/^\s*m\/s\.?\s*/i, "").trim();
  if (n.length < 2) return [];
  return query<{ id: number; no: string; d: string | null; stage: string; subject: string | null; typ: string; company: string; quotes: number }>(
    `SELECT e.id, e.enquiry_no AS no, e.enquiry_date::text AS d, e.stage, e.subject, e.enquiry_type AS typ, c.name AS company,
            (SELECT count(*)::int FROM quotes q WHERE q.enquiry_id=e.id AND NOT q.is_test) AS quotes
     FROM enquiries e JOIN clients c ON c.id=e.client_id
     WHERE e.duplicate_of IS NULL AND NOT c.hidden AND name_match(c.name, '%'||$1||'%') ORDER BY e.enquiry_date DESC NULLS LAST, e.id DESC LIMIT 25`, [n]);
}

export interface SaveArgs { path: string; name: string; company: string; enquiryId: number | null; quoteNo: string; date: string; total: number | null; work: "new_roll" | "job_work"; managerId: number | null; note: string; userId: number | null;
  /** the enquiry itself (used when a new enquiry is made): its own date, how it came, and the client's message if there is one */
  enquiryDate?: string; source?: string; message?: string;
  /** the sales manager's number is already on another quotation: record it anyway, marked as made outside the app */
  allowDuplicate?: boolean;
  /** for a revised version: what is being changed */
  revisionReason?: string;
  /** the client already has it: it is recorded as sent. Otherwise it is a quotation like any other, ready to go to the MD, the sales manager and the client */
  alreadySent?: boolean }

/** Is this quotation number already used? (shown on the page before saving) */
export async function numberInUse(no: string) {
  const n = no.trim();
  if (!n) return null;
  const nb = noBase(n);
  return one<{ id: number; enquiry_id: number; quote_no: string; company: string; d: string | null }>(
    `SELECT q.id, q.enquiry_id, q.quote_no, c.name AS company, q.quote_date::text AS d FROM quotes q JOIN enquiries e ON e.id=q.enquiry_id JOIN clients c ON c.id=e.client_id
     WHERE (lower(q.quote_no)=lower($1) OR lower(q.quote_no) LIKE lower($1) || ' (outside app%' OR lower(regexp_replace(q.quote_no, '-q$', '', 'i'))=lower($2)) AND NOT q.is_test ORDER BY q.id LIMIT 1`, [n, nb]);
}

/** Records the quotation as SENT (it already went to the client) and files its PDF. A new enquiry is made when none is chosen. */
export async function recordUploadedQuote(a: SaveArgs): Promise<{ enquiryId: number; created: boolean; quoteId: number }> {
  const root = path.resolve(ATT_DIR).toLowerCase();
  const full = path.resolve(a.path);
  if (!full.toLowerCase().startsWith(root) || !fs.existsSync(full)) throw new Error("The uploaded file is not there any more: upload it again.");
  const no = a.quoteNo.trim();
  if (!no) throw new Error("Type the quotation number.");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(a.date)) throw new Error("Pick the quotation date.");
  // the sales manager used whatever number he knew: if it is already on another quotation it is only recorded when you say so, and then it carries an "(outside app)" mark
  const dup = await numberInUse(no);
  // the number of a quotation already on THIS enquiry: this file is its revised version (same number, revision + 1)
  const revisionOf = !!dup && !!a.enquiryId && dup.enquiry_id === a.enquiryId;
  if (dup && !a.allowDuplicate && !revisionOf) throw new Error(`The number ${no} is already used by ${dup.company} (enquiry ${dup.enquiry_id}, ${dup.d ?? ""}). Tick "Record anyway" to keep it, marked as made outside the app.`);
  let storedNo = no;
  if (dup && !revisionOf) {
    storedNo = `${no} (outside app)`;
    for (let k = 2; (await one("SELECT 1 FROM quotes WHERE lower(quote_no)=lower($1)", [storedNo])) && k < 50; k++) storedNo = `${no} (outside app ${k})`;
  }

  let enquiryId = a.enquiryId, created = false;
  if (enquiryId) {
    if (!(await one("SELECT 1 FROM enquiries WHERE id=$1 AND duplicate_of IS NULL", [enquiryId]))) throw new Error("That enquiry does not exist (or is in the Bin).");
  } else {
    const company = a.company.replace(/^\s*m\/s\.?\s*/i, "").trim();
    if (company.length < 3) throw new Error("Type the company name.");
    const c = await resolveClient(company);
    const fy = financialYear(), tag = `${fy.slice(2, 4)}-${fy.slice(5, 7)}`, prefix = a.work === "new_roll" ? "NR" : "JW";
    const mx = await one<{ n: number }>("SELECT COALESCE(max(substring(ref from '[0-9]+$')::int),0)::int AS n FROM enquiries WHERE ref LIKE $1", [`${prefix}-${tag}/%`]);
    const mxe = await one<{ n: number }>("SELECT COALESCE(max(substring(enquiry_no from '[0-9]+$')::int),0)::int AS n FROM enquiries WHERE enquiry_no LIKE $1", [`AR/ENQ/${fy}/%`]);
    const ref = `${prefix}-${tag}/${String((mx?.n ?? 0) + 1).padStart(4, "0")}`, eno = `AR/ENQ/${fy}/${String((mxe?.n ?? 0) + 1).padStart(4, "0")}`;
    const msg = (a.message ?? "").trim();
    const eDate = /^\d{4}-\d{2}-\d{2}$/.test(a.enquiryDate ?? "") ? (a.enquiryDate as string) : a.date;
    const src = (a.source ?? "").trim() || (msg ? "Email" : "Quotation sent (no enquiry mail found)");
    const e = await one<{ id: number }>(
      `INSERT INTO enquiries (enquiry_no, ref, client_id, enquiry_date, received_at, source, enquiry_type, subject, sales_manager_id, stage, status, no_enquiry_on_file, client_message)
       VALUES ($1,$2,$3,$4::date,$4::date,$5,$6,$7,$8,'quoted','open',$9,$10) RETURNING id`,
      [eno, ref, c.id, eDate, src, a.work === "new_roll" ? "new_roll" : "jobwork", (msg.split("\n").map((x) => x.trim()).find((x) => x.length > 8) ?? `Quotation ${no}`).slice(0, 140), a.managerId, !msg, msg ? msg.slice(0, 6000) : null]);
    enquiryId = e!.id; created = true;
    await run("INSERT INTO activity (enquiry_id, by_user, action, detail) VALUES ($1,$2,'Enquiry recorded together with an uploaded quotation',$3)", [enquiryId, a.userId, `${storedNo}${msg ? "" : " · no enquiry message was received"}`]);
  }
  const enq = (await one<{ client_id: number }>("SELECT client_id FROM enquiries WHERE id=$1", [enquiryId]))!;
  let rev = 0;
  if (revisionOf) {
    rev = ((await one<{ n: number | null }>("SELECT max(revision)::int AS n FROM quotes WHERE enquiry_id=$1 AND NOT is_test AND revision < 90", [enquiryId]))?.n ?? 0) + 1;
    await run("UPDATE quotes SET status='superseded' WHERE enquiry_id=$1 AND NOT is_test AND status NOT IN ('rejected','superseded')", [enquiryId]);
  }
  const sentAlready = a.alreadySent === true;
  const ins = await one<{ id: number }>(
    `INSERT INTO quotes (quote_no, enquiry_id, revision, quote_date, status, pdf_url, sent_at, sent_via, own_pdf, subtotal, internal_notes, created_by, revision_reason)
     VALUES ($1,$2,${rev},$3::date,${sentAlready ? "'sent'" : "'draft'"},$4,$5::timestamptz,$10::text,true,$6,$7,$8,$9) RETURNING id`,
    [storedNo, enquiryId, a.date, full, sentAlready ? `${a.date}T12:00:00+05:30` : null, a.total ?? 0,
      ((a.note.trim() || "Recorded from an uploaded quotation (made outside the app).") + (dup ? ` Number on the sales manager's PDF: ${no}, also used by ${dup.company} (${dup.quote_no}).` : "")).slice(0, 500), a.userId, revisionOf ? a.revisionReason?.trim().slice(0, 500) || null : null, sentAlready ? "uploaded" : null]);
  await run("INSERT INTO documents (enquiry_id, client_id, kind, name, url) VALUES ($1,$2,'quote',$3,$4)", [enquiryId, enq.client_id, a.name, "file:///" + full.replace(/\\/g, "/")]);
  await run("UPDATE enquiries SET stage=CASE WHEN stage='enquiry' THEN 'quoted' ELSE stage END, status=CASE WHEN status='lost' THEN 'open' ELSE status END, sales_manager_id=COALESCE(sales_manager_id,$2) WHERE id=$1", [enquiryId, a.managerId]);
  await run("INSERT INTO activity (enquiry_id, by_user, action, detail) VALUES ($1,$2,'Quotation recorded from an uploaded PDF',$3)", [enquiryId, a.userId, storedNo + (a.total ? ` · Rs ${Math.round(a.total).toLocaleString("en-IN")}` : "")]);
  clearCache();
  return { enquiryId: enquiryId!, created, quoteId: ins!.id };
}
