// One row per enquiry of a company, with every step of its journey in the same row:
// enquiry, costing sheet, quotation, revision, PI, PO, advance, tax invoice, balance, payment reminder. Read from the same tables as everything else.
import { query } from "./db";
import { piKeySql } from "./piVersions";
import { ROLLERS_SQL, WORK_SQL } from "./desk";

export interface JourneyRow {
  id: number; d: string | null; stage: string; work: string; rollers: string | null; fresh: boolean;
  ncost: number; ncost_ok: number; cost_roll: number | null;
  nq: number; q_made: string | null; q_id: number | null; quote_no: string | null; q_rev: number | null; q_status: string | null; q_sent: string | null;
  npi: number; pi_id: number | null; pi_no: string | null; pi_sent: string | null; pi_amount: number | null;
  npo: number; po_no: string | null; po_date: string | null; po_value: number | null;
  ch_no: string | null; ch_date: string | null; ch_file: string | null;
  paid_adv: number; paid_all: number;
  nti: number; ti_id: number | null; ti_no: string | null; ti_date: string | null; ti_amount: number | null; invoiced: number; due: number;
  last_reminder: string | null; mgrs: string | null;
  cost_date: string | null; q_date: string | null; pi_date: string | null; adv_date: string | null; last_paid: string | null;
  pi_pdf: string | null; pi_rev: number | null; po_pdf: string | null; ti_pdf: string | null; ti_copy: string | null;
  /** where the latest quotation and PI stand: with the manager, or sent to the client (and how) */
  reviewed: boolean;
  pos: { id: number; no: string | null; status: string | null }[];
  q_handed: string | null; q_via: string | null; q_mailed: boolean; pi_handed: string | null; pi_via: string | null; pi_mailed: boolean;
}

export async function companyJourney(clientId: number, n: number, onlyEnquiry?: number): Promise<JourneyRow[]> {
  return query<JourneyRow>(
    `SELECT e.id, e.enquiry_date::text AS d, e.stage, ${WORK_SQL} AS work, ${ROLLERS_SQL} AS rollers, (e.created_at > now() - interval '2 days') AS fresh,
       (SELECT count(*)::int FROM enquiry_costings k WHERE k.enquiry_id=e.id) AS ncost,
       (SELECT count(*)::int FROM enquiry_costings k WHERE k.enquiry_id=e.id AND k.status='approved') AS ncost_ok,
       (SELECT k.roll_id FROM enquiry_costings k WHERE k.enquiry_id=e.id ORDER BY k.updated_at DESC LIMIT 1) AS cost_roll,
       (SELECT max(k.updated_at)::text FROM enquiry_costings k WHERE k.enquiry_id=e.id) AS cost_date,
       (SELECT max(y.paid_on)::text FROM payments y WHERE y.enquiry_id=e.id) AS last_paid,
       COALESCE((SELECT max(y.paid_on)::text FROM payments y WHERE y.enquiry_id=e.id AND y.reference ILIKE 'Advance%'), (SELECT max(z.advance_date)::text FROM proforma_invoices z WHERE z.enquiry_id=e.id AND z.advance_received > 0)) AS adv_date,
       (SELECT count(*)::int FROM quotes x WHERE x.enquiry_id=e.id AND NOT x.is_test) AS nq,
       q.id AS q_id, q.made_from AS q_made, q.quote_date::text AS q_date, q.quote_no, q.revision AS q_rev, q.status AS q_status, q.sent_at::text AS q_sent,
       COALESCE(q.handed_at, q.mgr_shared_at)::text AS q_handed, q.sent_via AS q_via, (q.emailed_at IS NOT NULL OR EXISTS (SELECT 1 FROM emails m WHERE m.enquiry_id=e.id AND m.direction='out' AND m.classification IN ('quotation','revised_quotation'))) AS q_mailed,
       COALESCE(p.handed_at, p.mgr_shared_at)::text AS pi_handed, p.sent_via AS pi_via, (p.emailed_at IS NOT NULL OR EXISTS (SELECT 1 FROM emails m WHERE m.enquiry_id=e.id AND m.direction='out' AND m.classification='pi')) AS pi_mailed,
       (SELECT count(DISTINCT ${piKeySql("y")})::int FROM proforma_invoices y WHERE y.enquiry_id=e.id) AS npi,
       p.id AS pi_id, p.pi_date::text AS pi_date, p.pi_no, p.sent_on::text AS pi_sent, p.amount::float8 AS pi_amount, p.pdf_url AS pi_pdf, p.revision AS pi_rev,
       (SELECT count(*)::int FROM purchase_orders z WHERE z.enquiry_id=e.id) AS npo,
       (e.reviewed_at IS NOT NULL) AS reviewed,
       (SELECT COALESCE(json_agg(x), '[]'::json) FROM (SELECT o.id, o.po_no AS no, o.order_status AS status FROM purchase_orders o WHERE o.enquiry_id=e.id ORDER BY o.po_date DESC NULLS LAST, o.id DESC) x) AS pos,
       po.po_no, po.po_date::text AS po_date, po.value::float8 AS po_value, po.pdf_url AS po_pdf,
       ch.challan_in_no AS ch_no, ch.d AS ch_date, ch.file_url AS ch_file,
       COALESCE((SELECT sum(y.amount) FROM payments y WHERE y.enquiry_id=e.id AND y.reference ILIKE 'Advance%'),0)::float8
         + COALESCE((SELECT sum(z.advance_received) FROM proforma_invoices z WHERE z.enquiry_id=e.id AND NOT EXISTS (SELECT 1 FROM payments y2 WHERE y2.enquiry_id=e.id AND y2.reference = 'Advance against PI ' || z.pi_no)),0)::float8 AS paid_adv,
       COALESCE((SELECT sum(y.amount) FROM payments y WHERE y.enquiry_id=e.id),0)::float8 AS paid_all,
       (SELECT count(*)::int FROM invoices i WHERE i.enquiry_id=e.id) AS nti,
       ti.id AS ti_id, ti.invoice_no AS ti_no, ti.invoice_date::text AS ti_date, ti.amount::float8 AS ti_amount, ti.pdf_url AS ti_pdf, ti.tally_copy_url AS ti_copy,
       COALESCE((SELECT sum(i.amount) FROM invoices i WHERE i.enquiry_id=e.id),0)::float8 AS invoiced,
       COALESCE((SELECT sum(COALESCE(i.open_amount, i.amount)) FROM invoices i WHERE i.enquiry_id=e.id AND NOT COALESCE(i.settled,false)),0)::float8 AS due,
       (SELECT max(m.sent_at)::text FROM emails m WHERE m.enquiry_id=e.id AND m.classification='payment_reminder') AS last_reminder,
       NULLIF(concat_ws(' + ', (SELECT name FROM app_users WHERE id=e.sales_manager_id), (SELECT name FROM app_users WHERE id=e.second_manager_id)), '') AS mgrs
     FROM enquiries e
     LEFT JOIN LATERAL (SELECT id, quote_no, quote_date, revision, status, sent_at, handed_at, mgr_shared_at, sent_via, emailed_at, made_from FROM quotes q0 WHERE q0.enquiry_id=e.id AND NOT q0.is_test ORDER BY revision DESC, id DESC LIMIT 1) q ON true
     LEFT JOIN LATERAL (SELECT id, pi_no, pi_date, sent_on, amount, pdf_url, revision, handed_at, mgr_shared_at, sent_via, emailed_at FROM proforma_invoices p0 WHERE p0.enquiry_id=e.id ORDER BY pi_date DESC NULLS LAST, revision DESC, id DESC LIMIT 1) p ON true
     LEFT JOIN LATERAL (SELECT po_no, po_date, value, pdf_url FROM purchase_orders o WHERE o.enquiry_id=e.id ORDER BY po_date DESC NULLS LAST, id DESC LIMIT 1) po ON true
     LEFT JOIN LATERAL (SELECT challan_in_no, COALESCE(challan_in_date, received_on)::text AS d, file_url FROM jobcards j0 WHERE j0.enquiry_id=e.id ORDER BY challan_in_date DESC NULLS LAST, id DESC LIMIT 1) ch ON true
     LEFT JOIN LATERAL (SELECT id, invoice_no, invoice_date, amount, pdf_url, tally_copy_url FROM invoices i0 WHERE i0.enquiry_id=e.id ORDER BY invoice_date DESC NULLS LAST, id DESC LIMIT 1) ti ON true
     WHERE e.client_id=$1 AND e.duplicate_of IS NULL AND e.binned_at IS NULL AND ($3::int IS NULL OR e.id=$3)
     ORDER BY CASE WHEN e.created_at > now() - interval '2 days' THEN e.created_at ELSE e.enquiry_date::timestamptz END DESC NULLS LAST, e.id DESC
     LIMIT $2`, [clientId, n, onlyEnquiry ?? null]);
}

export interface PayRow { id: number; enquiry_id: number; paid_on: string | null; amount: number; mode: string | null; reference: string | null }
/** The payments recorded against a company's enquiries, newest first, and how many there are in all. */
export async function companyPayments(clientId: number, n: number): Promise<{ total: number; rows: PayRow[] }> {
  const rows = await query<PayRow>(
    `SELECT y.id, y.enquiry_id, y.paid_on::text AS paid_on, y.amount::float8 AS amount, y.mode, y.reference FROM payments y JOIN enquiries e ON e.id=y.enquiry_id
     WHERE e.client_id=$1 AND e.duplicate_of IS NULL ORDER BY y.paid_on DESC NULLS LAST, y.id DESC LIMIT $2`, [clientId, n]);
  const t = await query<{ n: number }>("SELECT count(*)::int AS n FROM payments y JOIN enquiries e ON e.id=y.enquiry_id WHERE e.client_id=$1 AND e.duplicate_of IS NULL", [clientId]);
  return { total: t[0]?.n ?? 0, rows };
}
