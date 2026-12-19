import { query } from "./db";
import { cached } from "./cache";
import { BULK_SENDER_SRC } from "./bulkSender";

/** What has HAPPENED in the last 48 hours, in plain words, in the same row format as the alerts to act on: our quotations sent, POs / PIs / invoices recorded, new enquiries,
 *  and what a client wrote (followed up on our quotation, asked for a revision, complaint, payment, PO). Nothing to do in the app: it is here so it is not missed. */
export interface Happened { key: string; client_id: number; enquiry_id: number; company: string; manager: string | null; what: string; stage: string; at: string; when: string; mail: string | null; doc: { label: string; href: string } | null }

const STAGE: Record<string, string> = { enquiry: "Enquiry", quoted: "Quotation sent", revised: "Revised quotation", po: "PO received", pi: "PI raised", invoiced: "Invoiced", paid: "Paid" };
const stageOf = (s: string | null, st: string | null) => (st === "lost" ? "Lost" : STAGE[s ?? ""] ?? "Enquiry");
const whenTxt = (iso: string) => new Date(iso).toLocaleString("en-IN", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", hour12: false, timeZone: "Asia/Kolkata" });
const BULK = BULK_SENDER_SRC.replace(/'/g, "''");
const MG = "(SELECT u.name FROM app_users u WHERE u.id=COALESCE(e.sales_manager_id, c.sales_manager_id))";

export const happenedItems = () => cached("happened", 60_000, async (): Promise<Happened[]> => {
  const out: Happened[] = [];
  // 1. what a client wrote
  const mails = await query<{ mid: string; at: string; cls: string | null; cat: string; subj: string | null; eid: number; cid: number; company: string; stage: string | null; status: string | null; mgr: string | null; has_q: boolean; first_mail: boolean }>(
    `SELECT m.gmail_msg_id AS mid, m.sent_at::text AS at, m.classification AS cls, COALESCE(m.ai_cat,'') AS cat, left(m.subject,80) AS subj, e.id AS eid, e.client_id AS cid, c.name AS company, e.stage, e.status, ${MG} AS mgr,
            EXISTS (SELECT 1 FROM quotes q WHERE q.enquiry_id=e.id AND NOT q.is_test) AS has_q,
            NOT EXISTS (SELECT 1 FROM emails p WHERE p.enquiry_id=e.id AND p.sent_at < m.sent_at) AS first_mail
     FROM emails m JOIN enquiries e ON e.id=m.enquiry_id AND e.duplicate_of IS NULL JOIN clients c ON c.id=e.client_id
     WHERE m.direction='in' AND m.sent_at > now() - interval '48 hours' AND COALESCE(m.from_addr,'') !~* '${BULK}' AND c.name NOT ILIKE 'unknown%' AND c.name NOT ILIKE 'unsorted%'
     ORDER BY m.sent_at DESC LIMIT 120`).catch(() => []);
  for (const m of mails) {
    const cls = m.cls ?? "";
    const what = m.cat === "complaint" ? "Client complaint"
      : cls === "revision_request" || m.cat === "revision" ? "Client asked for a revised quotation"
      : cls === "po" || m.cat === "po" ? "Client sent a PO / order mail"
      : cls === "payment" || m.cat === "payment" ? "Client wrote about payment"
      : m.cat === "dispatch" ? "Client wrote about dispatch / delivery"
      : cls === "pi" ? "Client wrote about the proforma invoice"
      : cls === "followup" ? (m.has_q ? "Client followed up on our quotation" : ["po", "pi", "invoiced", "paid"].includes(m.stage ?? "") ? "Client followed up on the order" : "Client followed up")
      : cls === "enquiry" && m.first_mail ? "New enquiry received"
      : null;
    if (!what) continue;
    out.push({ key: `m-${m.mid}`, client_id: m.cid, enquiry_id: m.eid, company: m.company, manager: m.mgr, what: `${what}${m.subj ? " · " + m.subj : ""}`, stage: stageOf(m.stage, m.status), at: m.at, when: whenTxt(m.at), mail: m.mid, doc: null });
  }
  // 2. our quotations sent (made in the app, or recorded from our sent mail)
  const qs = await query<{ id: number; no: string; rev: number; sent: string | null; qd: string | null; rec: string | null; eid: number; cid: number; company: string; stage: string | null; status: string | null; mgr: string | null }>(
    `SELECT q.id, q.quote_no AS no, q.revision AS rev, q.sent_at::text AS sent, q.quote_date::text AS qd, a.at::text AS rec, e.id AS eid, e.client_id AS cid, c.name AS company, e.stage, e.status, ${MG} AS mgr
     FROM quotes q JOIN enquiries e ON e.id=q.enquiry_id AND e.duplicate_of IS NULL JOIN clients c ON c.id=e.client_id
     LEFT JOIN LATERAL (SELECT at FROM activity a WHERE a.enquiry_id=e.id AND a.action ILIKE 'Quotation recorded%' AND a.detail ILIKE q.quote_no || '%' ORDER BY a.at DESC LIMIT 1) a ON true
     WHERE NOT q.is_test AND (q.sent_at > now() - interval '48 hours' OR a.at > now() - interval '48 hours') ORDER BY GREATEST(q.sent_at, a.at) DESC LIMIT 40`).catch(() => []);
  for (const q of qs) {
    const at = ([q.sent, q.rec].filter(Boolean) as string[]).sort().reverse()[0];
    const late = !!q.rec && (!q.sent || q.sent < q.rec) && !!q.qd && Date.now() - new Date(q.qd).getTime() > 3 * 86_400_000;
    out.push({ key: `q-${q.id}`, client_id: q.cid, enquiry_id: q.eid, company: q.company, manager: q.mgr, what: `Quotation ${q.no.replace(/^ARLLP\//, "")}${q.rev > 0 ? " R" + q.rev : ""} sent to the client${late ? ` (dated ${new Date(q.qd!).toLocaleDateString("en-IN", { day: "numeric", month: "short" })}, now recorded)` : ""}`, stage: stageOf(q.stage, q.status), at, when: whenTxt(at), mail: null, doc: { label: "Open quotation", href: `/quotes/${q.id}/pdf` } });
  }
  // 3. other things recorded in the app
  const acts = await query<{ at: string; action: string; detail: string | null; eid: number; cid: number; company: string; stage: string | null; status: string | null; mgr: string | null }>(
    `SELECT a.at::text AS at, a.action, left(a.detail,70) AS detail, e.id AS eid, e.client_id AS cid, c.name AS company, e.stage, e.status, ${MG} AS mgr
     FROM activity a JOIN enquiries e ON e.id=a.enquiry_id AND e.duplicate_of IS NULL JOIN clients c ON c.id=e.client_id
     WHERE a.at > now() - interval '48 hours' AND (a.action ILIKE 'Enquiry created%' OR a.action ILIKE 'Second enquiry%' OR a.action ILIKE 'Proforma invoice recorded%' OR a.action ILIKE 'Invoice recorded%' OR a.action ILIKE 'PO recorded%' OR a.action ILIKE 'PO linked%')
     ORDER BY a.at DESC LIMIT 40`).catch(() => []);
  for (const a of acts) {
    const x = a.action.toLowerCase();
    const what = /enquiry created|second enquiry/.test(x) ? "New enquiry created" : /proforma/.test(x) ? "Proforma invoice recorded" : /invoice/.test(x) ? "Invoice recorded" : "PO received and recorded";
    out.push({ key: `a-${a.eid}-${a.at}`, client_id: a.cid, enquiry_id: a.eid, company: a.company, manager: a.mgr, what: `${what}${a.detail ? " · " + a.detail : ""}`, stage: stageOf(a.stage, a.status), at: a.at, when: whenTxt(a.at), mail: null, doc: null });
  }
  // newest first; one line per enquiry and kind of event
  const seen = new Set<string>();
  return out.sort((x, y) => y.at.localeCompare(x.at)).filter((h) => { const k = `${h.enquiry_id}|${h.what.split(" · ")[0]}`; if (seen.has(k)) return false; seen.add(k); return true; }).slice(0, 30);
});
