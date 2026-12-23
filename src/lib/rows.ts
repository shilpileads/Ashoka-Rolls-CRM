// The dashboard works from ONE list: every enquiry in the chosen period with its company's facts.
// Tiles, chip counts and the table are all counted from this list, so they always agree.
import { query } from "./db";
import { cached, keyOf } from "./cache";
import { LEAD_BUCKET_SQL } from "./journey";

export interface ERow {
  roll_types: string[] | null; // every roller name on the enquiry, for the dashboard's roll filter
  id: number; ref: string | null; client_id: number; company: string; in_tally: boolean; industry: string | null; loc: string | null; mkt: string | null;
  typ: string; jw: string | null; d: string | null; status: string; stage: string; nf: string | null;
  manager: string | null; mid: number | null; manager2: string | null; mid2: number | null; bucket: string; has_quote: boolean; qv: number | null; subject: string | null;
  // the tracker columns
  contact: { name: string | null; des: string | null; email: string | null; phone: string | null } | null; contacts_n: number;
  roll: { type: string | null; coating: string | null; qty: number | null; dia: number | null; fl: number | null; n: number } | null;
  quote: { no: string; rev: number; date: string | null; sent_at: string | null; via: string | null; status: string; value: number | null; sub: number | null; handed_at: string | null } | null;
  po: { no: string | null; date: string | null; value: number | null } | null;
  pi: { no: string | null; date: string | null; amt: number | null } | null;
  inv: { no: string | null; date: string | null; amt: number | null } | null;
  pay: { date: string | null; amt: number | null } | null;
  dates?: { q: string[]; po: string[]; inv: string[]; pay: string[] } | null; // every date on record per step, for the tracker's "Show by"
  lost_reason: string | null; remarks: string | null; dormant: boolean; with_mgr: boolean; noenq: boolean; reviewed: boolean; wk?: boolean;
  // everything on record for the enquiry, for the "+N" pop-ups, file links and the red "not recorded" marks
  source: string | null; mail_in: string | null; mail_guess?: boolean | null; mail_out: string | null;
  people: { name: string | null; des: string | null; email: string | null; phone: string | null }[];
  rolls_all: { type: string | null; section: string | null; coating: string | null; qty: number | null; dia: number | null; fl: number | null; shell_od: number | null; shell_thk: number | null; shaft_od: number | null; shaft_len: number | null; bearing_no: string | null; shell_material: string | null; hardness: string | null; cthk: string | null; drawing_no: string | null; drawing_link: string | null }[];
  assigned_at: string | null;
  quotes_all: { sheet?: string | null; note?: string | null; id: number; no: string; rev: number; date: string | null; sent_at: string | null; handed: string | null; via: string | null; mail: string | null; pdf: string | null; value: number | null }[];
  pos_all: { id: number; no: string | null; date: string | null; value: number | null; pdf: string | null; so_no: string | null; mail: string | null }[];
  pis_all: { id: number; no: string | null; date: string | null; amt: number | null; adv: number | null; pdf: string | null; mail: string | null; sent_via: string | null; sent_on: string | null; mailed: boolean; revision: number; handed: string | null }[];
  invs_all: { id: number; no: string | null; date: string | null; amt: number | null; pdf: string | null; mail: string | null; pending: number | null; tally: boolean; tcopy: string | null }[];
  pays_all: { date: string | null; amt: number | null; mode: string | null; mail: string | null; doc?: string | null }[];
  jobs: { id: number; job_no: string | null; challan_in_no: string | null; date: string | null; file: string | null; mail?: string | null }[];
  has_challan: boolean;
  /** the latest thing that happened on this enquiry: received, quotation made / handed / sent, PO, PI, challan, invoice, payment or a mail */
  last_act: string | null;
  /** the day the first quotation was made / handed over / sent: we quote within a day or two, so this is the month an enquiry belongs to */
  first_q: string | null;
  enq_docs: { id?: number; kind: string; name: string | null; url: string; guess?: boolean }[];
  ch_files: { name: string | null; url: string }[];
  disp: { no: string | null; date: string | null }[];
  disp_mail: { mid: string; date: string | null; subject: string | null }[];
}
export type JState = "toquote" | "withmgr" | "quoted" | "po" | "lost" | "dormant";
/** Still open: not ordered, lost or parked. */
export const OPEN_STATES: JState[] = ["toquote", "withmgr", "quoted"];
export const J_LABEL: Record<JState, string> = { toquote: "Quotation due", withmgr: "Quotation with manager (internal)", quoted: "Quotation sent", po: "PO received (PO / challan) / billed", lost: "Lost", dormant: "Dormant" };

/** Automatic double-check of one enquiry: short plain notes on what looks off, so a review can go straight to it. Empty = nothing odd. */
export function flagsOf(r: ERow): string[] {
  const billing = r.source === "Tally" || r.source === "Invoice (Credflow)";
  if (billing && !r.has_quote && !r.po && !r.mail_in) return ["Made from billing only: no enquiry, quotation or PO on record"];
  const f: string[] = [];
  if (!billing && !r.noenq && !r.mail_in && /^Email/.test(r.source ?? "")) f.push("Enquiry mail not found");
  if (r.po && !r.has_quote && !r.pi && !r.noenq) f.push("PO, but no quotation or PI on record");
  if (r.inv && !r.po && !r.has_challan && !billing) f.push("Invoice, but no PO or challan");
  const gap = (a: string, b: string) => (Date.parse(a) - Date.parse(b)) / 86400000;
  const d = r.d, pd = r.po?.date, qd = r.quote?.date, vd = r.inv?.date;
  if (!r.noenq && d && pd && gap(pd, d) < -1) f.push("PO dated before the enquiry");
  if (!r.noenq && d && qd && gap(qd, d) < -1) f.push("Quotation dated before the enquiry");
  if (pd && vd && gap(vd, pd) < -1 && !billing) f.push("Invoice dated before the PO");
  if (!r.manager && !billing) f.push("No sales manager");
  if (r.typ === "jobwork" && !r.jw) f.push("Job type not set");
  if (!billing && (!r.roll?.type || /^single roll$/i.test(r.roll.type))) f.push("Roll not named");
  return f;
}

export function stateOf(r: ERow): JState {
  if ((r.status === "lost" || r.stage === "lost") && !(r.po || r.pi || r.inv || r.pay)) return "lost"; // a bill or proforma on file beats a lost flag
  if ((r.status === "won" && r.stage !== "pi") || ["po", "invoiced", "paid"].includes(r.stage) || r.po || r.has_challan || r.inv || r.pay) return "po"; // an order (PO or challan) or a bill exists; a proforma alone is NOT an order
  if (r.dormant) return "dormant"; // parked by hand: not counted as open
  const q = r.quote;
  // made and given to the manager, but not yet sent to the client
  const sentToClient = !!q && (!!q.sent_at || q.status === "sent");
  if (!sentToClient && (r.with_mgr || (q && q.status === "with_manager"))) return "withmgr";
  // a quotation that is made but not yet sent to the client is still to be sent, not "sent"
  if (q && !q.sent_at && ["draft", "pending_approval", "changes_requested", "approved"].includes(q.status) && !["quoted", "revised"].includes(r.stage)) return "toquote";
  if (r.has_quote || ["quoted", "revised"].includes(r.stage)) return "quoted";
  return "toquote";
}

/** After a PO the stage keeps moving: PI raised, PI sent to client, advance received, TI (tax invoice) raised, payment received. Worked out from the PI / invoices / payments on record. null = plain "PO received". */
export function stageDetail(r: ERow, st: JState): { label: string } | null {
  if (st !== "po") return null;
  const invs = r.invs_all ?? [], pays = r.pays_all ?? [];
  const settled = (x: ERow["invs_all"][number]) => (x.tally ? !(x.pending && x.pending > 0) : pays.length > 0);
  if (invs.length && invs.every(settled)) return { label: "Payment received" };
  if (invs.length) return { label: "TI raised" };
  if (pays.length) return { label: "Advance received" };
  const pis = r.pis_all ?? [];
  if (pis.length) return { label: pis.some((x) => x.sent_on || x.sent_via || x.mailed) ? "PI sent to client" : "PI raised" }; // raised, then sent to the client (by mail, WhatsApp or marked by hand)
  return null;
}

async function _rows(from: string | null, to: string | null, only?: "withmgr", lite = false, ids?: number[]): Promise<ERow[]> {
  const p: unknown[] = [];
  const w = ["e.duplicate_of IS NULL", "NOT c.hidden", "NOT c.not_a_company"];
  if (from) { p.push(from); w.push(`e.enquiry_date >= $${p.length}::date`); }
  if (to) { p.push(to); w.push(`e.enquiry_date <= $${p.length}::date`); }
  if (ids) { p.push(ids); w.push(`e.id = ANY($${p.length}::int[])`); }
  // everything waiting with a manager, whatever month it came in
  if (only === "withmgr") w.push("e.status='open' AND NOT e.dormant AND NOT EXISTS (SELECT 1 FROM quotes s WHERE s.enquiry_id=e.id AND NOT s.is_test AND (s.sent_at IS NOT NULL OR s.status='sent')) AND (e.with_mgr OR EXISTS (SELECT 1 FROM quotes h WHERE h.enquiry_id=e.id AND NOT h.is_test AND h.status='with_manager'))");
  let sql = `SELECT e.id, (SELECT array_agg(DISTINCT r.roll_type) FILTER (WHERE COALESCE(r.roll_type,'')<>'') FROM enquiry_rolls r WHERE r.enquiry_id=e.id) AS roll_types, e.client_ref AS ref, e.client_id, c.name AS company, c.in_tally, c.industry, c.serviced_from AS loc, c.market_type AS mkt,
            e.enquiry_type AS typ, e.jobwork_types AS jw, e.enquiry_date::text AS d, e.status, e.stage, e.next_followup::text AS nf,
            u.name AS manager, e.sales_manager_id AS mid, u2.name AS manager2, e.second_manager_id AS mid2, ${LEAD_BUCKET_SQL} AS bucket,
            EXISTS (SELECT 1 FROM quotes q WHERE q.enquiry_id=e.id) AS has_quote,
            (SELECT sum(l.qty*l.unit_price) FROM quote_lines l JOIN quotes q ON q.id=l.quote_id
              WHERE q.enquiry_id=e.id AND q.revision=(SELECT max(revision) FROM quotes WHERE enquiry_id=e.id))::float8 AS qv,
            e.subject,
            EXISTS (SELECT 1 FROM jobcards jc0 WHERE jc0.enquiry_id=e.id) AS has_challan,
            (SELECT (min(COALESCE(fq9.sent_at, fq9.handed_at, fq9.quote_date::timestamptz)) AT TIME ZONE 'Asia/Kolkata')::date::text FROM quotes fq9 WHERE fq9.enquiry_id=e.id AND NOT fq9.is_test) AS first_q,
            GREATEST(e.enquiry_date::timestamptz,
              (SELECT max(GREATEST(q9.sent_at, q9.handed_at, q9.created_at)) FROM quotes q9 WHERE q9.enquiry_id=e.id AND NOT q9.is_test),
              (SELECT max(po9.po_date)::timestamptz FROM purchase_orders po9 WHERE po9.enquiry_id=e.id),
              (SELECT max(GREATEST(pi9.pi_date::timestamptz, pi9.handed_at)) FROM proforma_invoices pi9 WHERE pi9.enquiry_id=e.id),
              (SELECT max(jc9.challan_in_date)::timestamptz FROM jobcards jc9 WHERE jc9.enquiry_id=e.id),
              (SELECT max(iv9.invoice_date)::timestamptz FROM invoices iv9 WHERE iv9.enquiry_id=e.id),
              (SELECT max(py9.paid_on)::timestamptz FROM payments py9 WHERE py9.enquiry_id=e.id),
              (SELECT max(m9.sent_at) FROM emails m9 WHERE m9.enquiry_id=e.id))::date::text AS last_act,
            (SELECT COALESCE(json_agg(x), '[]'::json) FROM (SELECT d.name, d.url FROM documents d WHERE d.enquiry_id=e.id AND d.kind='challan' ORDER BY d.id) x) AS ch_files,
            (SELECT COALESCE(json_agg(x), '[]'::json) FROM (SELECT d.id, d.kind, d.name, d.url, EXISTS (SELECT 1 FROM emails g WHERE g.gmail_msg_id=d.gmail_msg_id AND g.enquiry_id=e.id AND NOT (COALESCE(g.matched_by,'') NOT LIKE '%latest_enquiry%' AND COALESCE(g.matched_by,'') NOT LIKE 'client_name%' AND (COALESCE(g.matched_by,'') <> 'thread' OR EXISTS (SELECT 1 FROM emails c WHERE c.thread_hex=g.thread_hex AND c.enquiry_id=g.enquiry_id AND COALESCE(c.matched_by,'') NOT LIKE '%latest_enquiry%' AND COALESCE(c.matched_by,'') NOT LIKE 'client_name%' AND COALESCE(c.matched_by,'') <> 'thread')))) AS guess FROM documents d WHERE d.enquiry_id=e.id AND d.kind IN ('drawing','enquiry','other') AND d.url NOT LIKE 'https://mail.google.com/%' AND NOT EXISTS (SELECT 1 FROM emails t WHERE t.gmail_msg_id=d.gmail_msg_id AND lower(t.classification) IN ('po','pi','invoice','invoice_issued','payment','payment_reminder','quotation','revised_quotation','bill_request')) AND d.url NOT IN (SELECT 'file:///' || replace(z.u, chr(92), '/') FROM (SELECT pdf_url u FROM purchase_orders WHERE enquiry_id=e.id UNION ALL SELECT pdf_url FROM proforma_invoices WHERE enquiry_id=e.id UNION ALL SELECT pdf_url FROM invoices WHERE enquiry_id=e.id UNION ALL SELECT pdf_url FROM quotes WHERE enquiry_id=e.id) z WHERE z.u IS NOT NULL) ORDER BY 4, (d.kind='other'), d.id LIMIT 12) x) AS enq_docs,
            (SELECT json_build_object('name', ct.name, 'des', ct.designation, 'email', ct.email, 'phone', ct.phone)
               FROM contacts ct
               WHERE (ct.id=e.contact_id OR ct.client_id=c.id)
                 AND COALESCE(ct.email,'') !~* '(credflow|ashokaroll|amdllp|mailer-daemon|noreply|no-reply)' AND COALESCE(ct.name,'') !~* 'ashoka'
               ORDER BY (ct.id=e.contact_id) DESC, (ct.name IS NOT NULL AND ct.name<>'') DESC, (ct.phone IS NOT NULL AND ct.phone<>'') DESC, ct.is_primary DESC, ct.id LIMIT 1) AS contact,
            (SELECT count(*)::int FROM contacts ct WHERE ct.client_id=c.id AND COALESCE(ct.email,'') !~* '(credflow|ashokaroll|amdllp|mailer-daemon|noreply|no-reply)' AND COALESCE(ct.name,'') !~* 'ashoka') AS contacts_n,
            (SELECT json_build_object('type', r.roll_type, 'coating', r.coating, 'qty', r.qty, 'dia', r.dia::float8, 'fl', r.fl::float8,
                                      'n', (SELECT count(*)::int FROM enquiry_rolls x WHERE x.enquiry_id=e.id))
               FROM enquiry_rolls r WHERE r.enquiry_id=e.id ORDER BY r.line_no, r.id LIMIT 1) AS roll,
            (SELECT json_build_object('no', q.quote_no, 'rev', q.revision, 'date', q.quote_date::text, 'sent_at', q.sent_at::date::text, 'via', q.sent_via,
                                      'status', q.status, 'handed_at', q.handed_at::date::text, 'sub', q.subtotal::float8,
                                      'value', (SELECT sum(l.qty*l.unit_price)::float8 FROM quote_lines l WHERE l.quote_id=q.id))
               FROM quotes q WHERE q.enquiry_id=e.id ORDER BY q.revision DESC, q.id DESC LIMIT 1) AS quote,
            (SELECT json_build_object('no', p.po_no, 'date', p.po_date::text, 'value', (SELECT sum(x.value)::float8 FROM purchase_orders x WHERE x.enquiry_id=e.id))
               FROM purchase_orders p WHERE p.enquiry_id=e.id ORDER BY p.po_date NULLS LAST, p.id LIMIT 1) AS po,
            (SELECT json_build_object('no', p.pi_no, 'date', p.pi_date::text, 'amt', p.amount::float8)
               FROM proforma_invoices p WHERE p.enquiry_id=e.id ORDER BY p.pi_date NULLS LAST, p.id LIMIT 1) AS pi,
            (SELECT json_build_object('no', i.invoice_no, 'date', i.invoice_date::text, 'amt', (SELECT sum(x.amount)::float8 FROM invoices x WHERE x.enquiry_id=e.id))
               FROM invoices i WHERE i.enquiry_id=e.id ORDER BY i.invoice_date NULLS LAST, i.id LIMIT 1) AS inv,
            (SELECT json_build_object('date', y.paid_on::text, 'amt', (SELECT sum(x.amount)::float8 FROM payments x WHERE x.enquiry_id=e.id))
               FROM payments y WHERE y.enquiry_id=e.id ORDER BY y.paid_on NULLS LAST, y.id LIMIT 1) AS pay,
            json_build_object('q', COALESCE((SELECT array_agg(DISTINCT COALESCE(q.sent_at::date, q.quote_date)::text) FROM quotes q WHERE q.enquiry_id=e.id AND NOT q.is_test AND COALESCE(q.sent_at::date, q.quote_date) IS NOT NULL), '{}'),
                              'po', COALESCE((SELECT array_agg(DISTINCT x.po_date::text) FROM purchase_orders x WHERE x.enquiry_id=e.id AND x.po_date IS NOT NULL), '{}'),
                              'inv', COALESCE((SELECT array_agg(DISTINCT x.invoice_date::text) FROM invoices x WHERE x.enquiry_id=e.id AND x.invoice_date IS NOT NULL), '{}'),
                              'pay', COALESCE((SELECT array_agg(DISTINCT x.paid_on::text) FROM payments x WHERE x.enquiry_id=e.id AND x.paid_on IS NOT NULL), '{}')) AS dates,
            e.lost_reason, e.remarks, e.dormant, e.with_mgr, e.no_enquiry_on_file AS noenq, (e.reviewed_at IS NOT NULL) AS reviewed, e.work_known AS wk,
            e.source, e.assigned_at::text AS assigned_at,
            (SELECT m.gmail_msg_id FROM emails m WHERE m.enquiry_id=e.id AND m.direction='in' AND (lower(m.classification)='enquiry' OR m.ai_verdict='enquiry') ORDER BY (CASE WHEN (COALESCE(m.matched_by,'') NOT LIKE '%latest_enquiry%' AND COALESCE(m.matched_by,'') NOT LIKE 'client_name%' AND (COALESCE(m.matched_by,'') <> 'thread' OR EXISTS (SELECT 1 FROM emails c WHERE c.thread_hex=m.thread_hex AND c.enquiry_id=m.enquiry_id AND COALESCE(c.matched_by,'') NOT LIKE '%latest_enquiry%' AND COALESCE(c.matched_by,'') NOT LIKE 'client_name%' AND COALESCE(c.matched_by,'') <> 'thread'))) THEN 0 ELSE 1 END), m.sent_at ASC NULLS LAST LIMIT 1) AS mail_in,
            (SELECT NOT (COALESCE(m.matched_by,'') NOT LIKE '%latest_enquiry%' AND COALESCE(m.matched_by,'') NOT LIKE 'client_name%' AND (COALESCE(m.matched_by,'') <> 'thread' OR EXISTS (SELECT 1 FROM emails c WHERE c.thread_hex=m.thread_hex AND c.enquiry_id=m.enquiry_id AND COALESCE(c.matched_by,'') NOT LIKE '%latest_enquiry%' AND COALESCE(c.matched_by,'') NOT LIKE 'client_name%' AND COALESCE(c.matched_by,'') <> 'thread'))) FROM emails m WHERE m.enquiry_id=e.id AND m.direction='in' AND (lower(m.classification)='enquiry' OR m.ai_verdict='enquiry') ORDER BY (CASE WHEN (COALESCE(m.matched_by,'') NOT LIKE '%latest_enquiry%' AND COALESCE(m.matched_by,'') NOT LIKE 'client_name%' AND (COALESCE(m.matched_by,'') <> 'thread' OR EXISTS (SELECT 1 FROM emails c WHERE c.thread_hex=m.thread_hex AND c.enquiry_id=m.enquiry_id AND COALESCE(c.matched_by,'') NOT LIKE '%latest_enquiry%' AND COALESCE(c.matched_by,'') NOT LIKE 'client_name%' AND COALESCE(c.matched_by,'') <> 'thread'))) THEN 0 ELSE 1 END), m.sent_at ASC NULLS LAST LIMIT 1) AS mail_guess,
            (SELECT m.gmail_msg_id FROM emails m WHERE m.enquiry_id=e.id AND m.direction='out' AND m.classification IN ('quotation','revised_quotation') ORDER BY m.sent_at DESC NULLS LAST LIMIT 1) AS mail_out,
            (SELECT COALESCE(json_agg(x), '[]'::json) FROM (SELECT ct.name, ct.designation AS des, ct.email, ct.phone FROM enquiry_contacts ec JOIN contacts ct ON ct.id=ec.contact_id
               WHERE ec.enquiry_id=e.id ORDER BY (ec.role='sender') DESC, ct.id LIMIT 12) x) AS people,
            (SELECT COALESCE(json_agg(x), '[]'::json) FROM (SELECT roll_type AS type, section, coating, qty, dia::float8 AS dia, fl::float8 AS fl, shell_od::float8 AS shell_od, shell_thk::float8 AS shell_thk,
               shaft_od::float8 AS shaft_od, shaft_len::float8 AS shaft_len, bearing_no, shell_material, hardness, coating_thickness AS cthk, drawing_no, drawing_link
               FROM enquiry_rolls WHERE enquiry_id=e.id ORDER BY line_no, id LIMIT 40) x) AS rolls_all,
            (SELECT COALESCE(json_agg(x), '[]'::json) FROM (SELECT q.id, q.working_sheet_url AS sheet, q.working_note AS note, q.quote_no AS no, q.revision AS rev, q.quote_date::text AS date, q.sent_at::date::text AS sent_at, q.handed_at::date::text AS handed, q.sent_via AS via, COALESCE((SELECT m.gmail_msg_id FROM emails m WHERE m.enquiry_id=e.id AND m.direction='out' AND m.classification IN ('quotation','revised_quotation') AND q.sent_at IS NOT NULL AND abs(extract(epoch FROM (m.sent_at - q.sent_at))) < 259200 ORDER BY abs(extract(epoch FROM (m.sent_at - q.sent_at))) LIMIT 1), (SELECT a.email_key FROM email_attachments a WHERE a.saved_path = q.pdf_url AND q.pdf_url IS NOT NULL LIMIT 1)) AS mail, q.pdf_url AS pdf,
               (SELECT sum(l.qty*l.unit_price)::float8 FROM quote_lines l WHERE l.quote_id=q.id) AS value FROM quotes q WHERE q.enquiry_id=e.id AND NOT q.is_test ORDER BY q.revision, q.id) x) AS quotes_all,
            (SELECT COALESCE(json_agg(x), '[]'::json) FROM (SELECT id, po_no AS no, po_date::text AS date, value::float8 AS value, pdf_url AS pdf, so_no, (SELECT m.gmail_msg_id FROM emails m WHERE m.enquiry_id=e.id AND m.classification='po' AND m.direction='in' ORDER BY abs(extract(epoch FROM (m.sent_at - po_date::timestamptz))) LIMIT 1) AS mail FROM purchase_orders WHERE enquiry_id=e.id ORDER BY po_date NULLS LAST, id) x) AS pos_all,
            (SELECT COALESCE(json_agg(x), '[]'::json) FROM (SELECT id, pi_no AS no, pi_date::text AS date, amount::float8 AS amt, advance_received::float8 AS adv, pdf_url AS pdf, revision, handed_at::date::text AS handed, sent_via, sent_on::text AS sent_on, EXISTS (SELECT 1 FROM emails m WHERE m.enquiry_id=e.id AND m.classification='pi' AND m.direction='out') AS mailed, (SELECT m.gmail_msg_id FROM emails m WHERE m.enquiry_id=e.id AND m.classification='pi' ORDER BY (m.direction='out') DESC, abs(extract(epoch FROM (m.sent_at - pi_date::timestamptz))) LIMIT 1) AS mail FROM proforma_invoices WHERE enquiry_id=e.id ORDER BY pi_date NULLS LAST, pi_no, revision, id) x) AS pis_all,
            (SELECT COALESCE(json_agg(x), '[]'::json) FROM (SELECT id, invoice_no AS no, invoice_date::text AS date, amount::float8 AS amt, pdf_url AS pdf, COALESCE(tally_copy_url, CASE WHEN pdf_url ~ 'tally-invoices' THEN pdf_url END) AS tcopy, (SELECT sum(b.pending)::float8 FROM tally_bills b WHERE b.bill_ref = invoices.invoice_no) AS pending, (tally_guid IS NOT NULL) AS tally, mail_msg_id AS mail FROM invoices WHERE enquiry_id=e.id ORDER BY invoice_date NULLS LAST, id) x) AS invs_all,
            (SELECT COALESCE(json_agg(x), '[]'::json) FROM (SELECT paid_on::text AS date, amount::float8 AS amt, mode, (SELECT d.url FROM documents d WHERE d.enquiry_id=e.id AND d.kind='receipt' AND d.name = 'Receipt ' || payments.reference ORDER BY d.id LIMIT 1) AS doc, COALESCE(confirm_mail, (SELECT m.gmail_msg_id FROM emails m WHERE m.enquiry_id=e.id AND m.classification='payment' ORDER BY abs(extract(epoch FROM (m.sent_at - paid_on::timestamptz))) LIMIT 1)) AS mail FROM payments WHERE enquiry_id=e.id ORDER BY paid_on NULLS LAST, id) x) AS pays_all,
            (SELECT COALESCE(json_agg(x), '[]'::json) FROM (SELECT j.id, j.job_no, j.challan_in_no, j.challan_in_date::text AS date, j.file_url AS file, (SELECT m.gmail_msg_id FROM emails m WHERE m.enquiry_id=e.id AND m.direction='in' AND (m.subject ~* '(rgp|challan|gate pass)' OR (j.challan_in_no IS NOT NULL AND m.body_text LIKE '%' || split_part(j.challan_in_no,' ',1) || '%')) ORDER BY abs(extract(epoch FROM (m.sent_at - COALESCE(j.challan_in_date, j.received_on)::timestamptz))) LIMIT 1) AS mail FROM jobcards j WHERE j.enquiry_id=e.id ORDER BY j.id) x) AS jobs,
            (SELECT COALESCE(json_agg(x), '[]'::json) FROM (SELECT DISTINCT d.challan_out_no AS no, d.out_date::text AS date FROM jobcards j JOIN jobcard_rollers r ON r.jobcard_id=j.id
               JOIN jw_dispatch_lines l ON l.roller_id=r.id JOIN jw_dispatches d ON d.id=l.dispatch_id WHERE j.enquiry_id=e.id) x) AS disp,
            (SELECT COALESCE(json_agg(x), '[]'::json) FROM (SELECT m.gmail_msg_id AS mid, m.sent_at::date::text AS date, m.subject FROM emails m WHERE m.enquiry_id=e.id AND m.direction='out'
               AND m.subject ~* 'dispatch|despatch|challan|gate pass|lr no|e-?way|lorry|transport' ORDER BY m.sent_at DESC LIMIT 3) x) AS disp_mail
     FROM enquiries e JOIN clients c ON c.id=e.client_id LEFT JOIN app_users u ON u.id=e.sales_manager_id LEFT JOIN app_users u2 ON u2.id=e.second_manager_id
     WHERE ${w.join(" AND ")}
     ORDER BY e.enquiry_date DESC NULLS LAST, e.id DESC`;
  if (lite) {
    // counting and totals do not need each enquiry's mails, document lists or contacts: leave them out (the rows on screen are loaded in full afterwards)
    sql = sql.replace(/\(SELECT json_build_object\('name', ct\.name[\s\S]*?AS contacts_n,/, "NULL::json AS contact, 0 AS contacts_n,")
      .replace(/\(SELECT m\.gmail_msg_id FROM emails m WHERE m\.enquiry_id=e\.id AND m\.direction='in'[\s\S]*?AS people,/, "NULL AS mail_in, NULL AS mail_out, '[]'::json AS people,")
      .replace(/(AS rolls_all,)[\s\S]*?(\s+FROM enquiries e JOIN clients c)/, "$1 '[]'::json AS quotes_all, '[]'::json AS pos_all, '[]'::json AS pis_all, '[]'::json AS invs_all, '[]'::json AS pays_all, '[]'::json AS jobs, '[]'::json AS disp, '[]'::json AS disp_mail$2");
  }
  return query<ERow>(sql, p);
}
/** Light rows: enough to count, total and sort. */
export const enquiryRows = (from: string | null, to: string | null, only?: "withmgr") => cached("erows:" + keyOf([from, to, only]), 900_000, () => _rows(from, to, only, true));
/** Full rows (mails, documents, every roll) for just the enquiries shown. */
export const enquiryDetail = (ids: number[]) => (ids.length ? cached("edetail:" + keyOf(ids), 180_000, () => _rows(null, null, undefined, false, ids)) : Promise.resolve([] as ERow[]));   // the heavy per-row detail is remembered for a few minutes (every write clears it)

export interface RowFilter {
  /** roller names (the dashboard's roll drop-down): an enquiry passes if any of its rollers is one of these */
  roll?: string[];
  /** column filters of the tracker header, tokens like "quote:sent", "challan:no", "po:yes", "pi:yes" (one group = any of its tokens) */
  step?: string[];
  mode: "in" | "out" | "all"; location: string[]; market: string[]; industry: string[]; type: string[]; jw: string[]; manager: string[]; bucket: string[]; client: string[]; age: string[]; source: string[]; asg: string[];
}
/** How long an enquiry has been waiting, in the buckets the dashboard offers. */
export const AGE_BUCKETS = [{ k: "0-2", l: "up to 2 days" }, { k: "3-7", l: "3–7 days" }, { k: "8-30", l: "8–30 days" }, { k: "31+", l: "over 30 days" }];
export function ageKey(d: string | null): string {
  const days = d ? Math.max(0, Math.floor((Date.now() - new Date(d).getTime()) / 86_400_000)) : 0;
  return days <= 2 ? "0-2" : days <= 7 ? "3-7" : days <= 30 ? "8-30" : "31+";
}
/** `skip` leaves one group out, which is how a chip shows what it WOULD give if you picked it. */
/** The way an enquiry reached us, in the few groups the filter offers. */
export function srcKey(s: string | null): string {
  const x = (s ?? "").toLowerCase();
  return !x ? "Not stated" : x.startsWith("email") ? "Email" : /verbal/.test(x) ? "Verbal" : /whatsapp/.test(x) ? "WhatsApp" : /phone|call/.test(x) ? "Phone call" : /exhibit/.test(x) ? "Exhibition" : /visit|walk/.test(x) ? "Visit / walk-in" : /refer/.test(x) ? "Reference" : /website/.test(x) ? "Website" : /indiamart/.test(x) ? "IndiaMART" : "Other";
}
export function passes(r: ERow, f: RowFilter, skip: keyof RowFilter | "" = ""): boolean {
  if (skip !== "mode" && f.mode !== "all" && (f.mode === "in") !== r.in_tally) return false;
  if (skip !== "location" && f.location.length && !(r.in_tally && r.loc && f.location.includes(r.loc))) return false;
  if (skip !== "market" && f.market.length && !(r.mkt && f.market.includes(r.mkt))) return false;
  if (skip !== "industry" && f.industry.length && !(r.industry && f.industry.includes(r.industry))) return false;
  if (skip !== "roll" && f.roll?.length && !(r.roll_types ?? []).some((t) => f.roll!.includes(t))) return false;
  if (skip !== "type" && f.type.length && !f.type.includes(r.typ)) return false;
  if (skip !== "jw" && f.jw.length && !f.jw.some((k) => (k === "Unspecified" ? r.typ === "jobwork" && !(r.jw ?? "").trim() : (r.jw ?? "").toLowerCase().includes(k.toLowerCase())))) return false;
  if (skip !== "manager" && f.manager.length && !f.manager.some((x) => (x === "none" ? r.mid === null : r.mid !== null && String(r.mid) === x))) return false;
  if (skip !== "source" && f.source.length && !f.source.includes(srcKey(r.source))) return false;
  if (skip !== "asg" && f.asg.length && !f.asg.includes(r.mid !== null ? "yes" : "no")) return false;
  if (skip !== "age" && f.age.length && !f.age.includes(ageKey(r.d))) return false;
  if (skip !== "bucket" && f.bucket.length && !(!r.in_tally && f.bucket.includes(r.bucket))) return false;
  if (f.step?.length) {
    const groups = new Map<string, string[]>();
    for (const t of f.step) { const [g, v] = t.split(":"); if (g && v) groups.set(g, [...(groups.get(g) ?? []), v]); }
    const sent = !!r.quote && (!!r.quote.sent_at || r.quote.status === "sent");
    const test: Record<string, (v: string) => boolean> = {
      quote: (v) => (v === "none" ? !r.has_quote : v === "mgr" ? !!r.quote && !sent : v === "sent" ? sent : v === "rev" ? (r.quote?.rev ?? 0) > 0 : true),
      challan: (v) => (v === "yes") === !!r.has_challan,
      po: (v) => (v === "yes") === !!r.po,
      pi: (v) => (v === "yes") === !!r.pi,
    };
    for (const [g, vs] of groups) if (test[g] && !vs.some((v) => test[g](v))) return false;
  }
  if (skip !== "client" && f.client.length && !f.client.includes(String(r.client_id))) return false;
  return true;
}

