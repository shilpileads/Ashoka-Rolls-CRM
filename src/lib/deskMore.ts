// The other folders of the desk: purchase orders, payments, balance to collect (with reminders), and dispatch. Same tables as the rest of the app.
import { piKeySql } from "./piVersions";
import { query } from "./db";
import { baseWhere, ROLLERS_SQL, WORK_SQL, type DF } from "./desk";

export interface PoRow {
  id: number; enquiry_id: number; po_no: string | null; po_date: string | null; value: number | null; pdf_url: string | null; company: string; client_id: number; work: string; rollers: string | null;
  /** from the PO's own lines (what was ordered); the enquiry's rollers and work stand in when the PO has no lines */
  po_rollers: string | null; po_work: string | null; enq_date: string | null; quote_id: number | null; quote_no: string | null; quote_rev: number | null;
  /** the day the PO was put into the app (the list is most-recently-uploaded first, then by the date on the PO) */
  added: string | null;
  order_status: string | null;
  /** the roller lines of the PO as read: roller, work, size, quantity, rate for one */
  lines: { r: string | null; w: string | null; d: number | null; f: number | null; q: number | null; p: number | null }[] | null;
}
/** How many orders are running and how many have gone out, for the tabs on the PO folder. */
export async function poCounts(company: number | null): Promise<{ active: number; dispatched: number; total: number }> {
  const r = await query<{ active: number; dispatched: number; total: number }>(
    `SELECT count(*) FILTER (WHERE o.order_status='active')::int AS active, count(*) FILTER (WHERE o.order_status='dispatched')::int AS dispatched, count(*)::int AS total
       FROM purchase_orders o JOIN enquiries e ON e.id=o.enquiry_id JOIN clients c ON c.id=e.client_id
      WHERE e.duplicate_of IS NULL AND e.binned_at IS NULL AND NOT c.hidden AND ($1::int IS NULL OR e.client_id=$1)`, [company]);
  return r[0] ?? { active: 0, dispatched: 0, total: 0 };
}
export async function deskPos(f: DF, status?: string): Promise<PoRow[]> {
  const p: unknown[] = []; const w = baseWhere(f, p, "o.po_date|o.created_at::date",
    "o.po_no ILIKE $P OR o.bill_name ILIKE $P OR o.contact ILIKE $P OR o.value::bigint::text ILIKE $P OR c.aka ILIKE $P OR EXISTS (SELECT 1 FROM po_lines l WHERE l.po_id=o.id AND (l.roller ILIKE $P OR l.description ILIKE $P))");
  if (status === "active" || status === "dispatched") { p.push(status); w.push(`o.order_status=$${p.length}`); }
  p.push(f.n + 1);
  return query<PoRow>(
    `SELECT o.order_status, o.id, o.enquiry_id, o.po_no, o.po_date::text AS po_date, o.value::float8 AS value, o.pdf_url, c.name AS company, e.client_id, ${WORK_SQL} AS work, ${ROLLERS_SQL} AS rollers,
            (SELECT string_agg(DISTINCT NULLIF(l.roller,''), ', ') FROM po_lines l WHERE l.po_id=o.id) AS po_rollers,
            (SELECT string_agg(DISTINCT NULLIF(l.work,''), ', ') FROM po_lines l WHERE l.po_id=o.id) AS po_work,
            e.enquiry_date::text AS enq_date, q.id AS quote_id, q.quote_no, q.revision AS quote_rev, o.created_at::date::text AS added,
            (SELECT json_agg(json_build_object('r', COALESCE(NULLIF(l.roller,''), left(l.description, 60)), 'w', l.work, 'd', l.dia, 'f', l.fl, 'q', l.qty, 'p', l.rate) ORDER BY l.line_no, l.id) FROM po_lines l WHERE l.po_id=o.id) AS lines
     FROM purchase_orders o JOIN enquiries e ON e.id=o.enquiry_id JOIN clients c ON c.id=e.client_id
     LEFT JOIN quotes q ON q.id=o.quote_id
     WHERE ${w.join(" AND ")} ORDER BY o.created_at::date DESC NULLS LAST, o.po_date DESC NULLS LAST, o.id DESC LIMIT $${p.length}`, p);
}

export interface ChallanRow {
  id: number; client_id: number | null; company: string; challan_no: string | null; d: string | null; job_no: string | null; file_url: string | null; rollers: string | null; work: string | null; qty_in: number; pending: number;
  enquiry_id: number | null; enq_rollers: string | null; pi_id: number | null; pi_no: string | null; quote_id: number | null; quote_no: string | null;
  vehicle_no: string | null; transporter: string | null; eway_no: string | null; return_by: string | null; declared_value: number | null; extra_json: string | null;
}
/** The challans rollers came in on (one per job card), including the ones typed from the old sheets. */
export async function deskChallans(f: DF): Promise<ChallanRow[]> {
  const p: unknown[] = []; const w = ["(c.id IS NULL OR NOT c.hidden)", "(e.id IS NULL OR e.binned_at IS NULL)"];
  if (f.company != null) { p.push(f.company); w.push(`jc.client_id=$${p.length}`); }
  if (f.from) { p.push(f.from); w.push(`COALESCE(jc.challan_in_date, jc.received_on) >= $${p.length}::date`); }
  if (f.to) { p.push(f.to); w.push(`COALESCE(jc.challan_in_date, jc.received_on) <= $${p.length}::date`); }
  for (const word of f.q.split(/\s+/).filter(Boolean).slice(0, 5)) {
    p.push(`%${word.replace(/[%_\\]/g, "")}%`); const n = `$${p.length}`;
    w.push(`(name_match(c.name, ${n}) OR name_match(jc.party_name, ${n}) OR jc.challan_in_no ILIKE ${n} OR jc.job_no ILIKE ${n} OR jc.po_ref ILIKE ${n} OR EXISTS (SELECT 1 FROM jobcard_rollers x WHERE x.jobcard_id=jc.id AND (x.roll_name ILIKE ${n} OR x.roller_job_no ILIKE ${n} OR x.job_work ILIKE ${n})))`);
  }
  p.push(f.n + 1);
  return query<ChallanRow>(
    `WITH pick AS (
       SELECT jc.id, jc.client_id, COALESCE(c.name, jc.party_name) AS company, jc.challan_in_no AS challan_no, COALESCE(jc.challan_in_date, jc.received_on) AS day, jc.job_no, jc.file_url, e.id AS enquiry_id, jc.vehicle_no, jc.transporter, jc.eway_no, jc.return_by::text AS return_by, jc.declared_value, jc.extra_json,
              (jc.file_url IS NOT NULL AND jc.created_at > now() - interval '2 days') AS fresh,
              (COALESCE(jc.challan_in_date, jc.received_on) > current_date + 1) AS odd
       FROM jobcards jc LEFT JOIN clients c ON c.id=jc.client_id LEFT JOIN enquiries e ON e.id=jc.enquiry_id AND e.duplicate_of IS NULL
       WHERE ${w.join(" AND ")} ORDER BY fresh DESC, odd ASC NULLS LAST, day DESC NULLS LAST, jc.id DESC LIMIT $${p.length})
     SELECT k.id, k.client_id, k.company, k.challan_no, k.day::text AS d, k.job_no, k.file_url, k.enquiry_id, k.vehicle_no, k.transporter, k.eway_no, k.return_by, k.declared_value, k.extra_json,
            (SELECT string_agg(COALESCE(NULLIF(x.roll_name,''),'Roller') || CASE WHEN COALESCE(x.finish_dia, x.initial_dia) IS NOT NULL AND x.face_len IS NOT NULL THEN ' ' || (round(COALESCE(x.finish_dia, x.initial_dia))::int)::text || 'x' || (round(x.face_len)::int)::text ELSE '' END, ', ' ORDER BY x.line_no) FROM jobcard_rollers x WHERE x.jobcard_id=k.id) AS rollers,
            (SELECT string_agg(DISTINCT NULLIF(x.job_work,''), ', ') FROM jobcard_rollers x WHERE x.jobcard_id=k.id) AS work,
            COALESCE((SELECT sum(x.qty_in) FROM jobcard_rollers x WHERE x.jobcard_id=k.id),0)::int AS qty_in,
            (COALESCE((SELECT sum(x.qty_in) FROM jobcard_rollers x WHERE x.jobcard_id=k.id),0) - COALESCE((SELECT sum(l.qty_out) FROM jw_dispatch_lines l JOIN jobcard_rollers x ON x.id=l.roller_id WHERE x.jobcard_id=k.id),0))::int AS pending,
            (SELECT ${ROLLERS_SQL} FROM enquiries e WHERE e.id=k.enquiry_id) AS enq_rollers,
            pi.id AS pi_id, pi.pi_no, q.id AS quote_id, q.quote_no
     FROM pick k
     LEFT JOIN LATERAL (SELECT id, pi_no FROM proforma_invoices z WHERE z.enquiry_id=k.enquiry_id ORDER BY pi_date DESC NULLS LAST, revision DESC, id DESC LIMIT 1) pi ON true
     LEFT JOIN LATERAL (SELECT id, quote_no FROM quotes z WHERE z.enquiry_id=k.enquiry_id AND NOT z.is_test ORDER BY revision DESC, id DESC LIMIT 1) q ON true
     ORDER BY k.fresh DESC, k.odd ASC NULLS LAST, k.day DESC NULLS LAST, k.id DESC`, p);
}

export interface PayRow2 { id: number; enquiry_id: number; paid_on: string | null; amount: number; mode: string | null; reference: string | null; company: string; client_id: number; work: string; rollers: string | null }
export async function deskPayments(f: DF): Promise<PayRow2[]> {
  const p: unknown[] = []; const w = baseWhere(f, p, "y.paid_on");
  if (f.status === "advance") w.push("y.reference ILIKE 'Advance%'");
  if (f.status === "other") w.push("COALESCE(y.reference,'') NOT ILIKE 'Advance%'");
  p.push(f.n + 1);
  return query<PayRow2>(
    `SELECT y.id, y.enquiry_id, y.paid_on::text AS paid_on, y.amount::float8 AS amount, y.mode, y.reference, c.name AS company, e.client_id, ${WORK_SQL} AS work, ${ROLLERS_SQL} AS rollers
     FROM payments y JOIN enquiries e ON e.id=y.enquiry_id JOIN clients c ON c.id=e.client_id
     WHERE ${w.join(" AND ")} ORDER BY y.paid_on DESC NULLS LAST, y.id DESC LIMIT $${p.length}`, p);
}

export interface BalRow { id: number; enquiry_id: number; invoice_no: string | null; d: string | null; amount: number | null; due: number; company: string; client_id: number; rollers: string | null; last_reminder: string | null; last_paid: string | null }
/** Tax invoices still to be collected, with the date of the last payment reminder mail and the last payment. */
export async function deskBalance(f: DF): Promise<BalRow[]> {
  const p: unknown[] = []; const w = baseWhere(f, p, "i.invoice_date");
  w.push("NOT COALESCE(i.settled,false)", "COALESCE(i.open_amount, i.amount, 0) > 0");
  p.push(f.n + 1);
  return query<BalRow>(
    `SELECT i.id, i.enquiry_id, i.invoice_no, i.invoice_date::text AS d, i.amount::float8 AS amount, COALESCE(i.open_amount, i.amount, 0)::float8 AS due, c.name AS company, e.client_id, ${ROLLERS_SQL} AS rollers,
            (SELECT max(m.sent_at)::text FROM emails m WHERE m.enquiry_id=e.id AND m.classification='payment_reminder') AS last_reminder,
            (SELECT max(y.paid_on)::text FROM payments y WHERE y.enquiry_id=e.id) AS last_paid
     FROM invoices i JOIN enquiries e ON e.id=i.enquiry_id JOIN clients c ON c.id=e.client_id
     WHERE ${w.join(" AND ")} ORDER BY i.invoice_date ASC NULLS LAST, i.id LIMIT $${p.length}`, p);
}

export interface DispRow { id: number; challan: string | null; d: string | null; invoice_no: string | null; remarks: string | null; n: number; company: string; client_id: number }
export async function deskDispatch(f: DF): Promise<DispRow[]> {
  const p: unknown[] = []; const w = ["NOT c.hidden"];
  if (f.company != null) { p.push(f.company); w.push(`d.client_id=$${p.length}`); }
  if (f.from) { p.push(f.from); w.push(`d.out_date >= $${p.length}::date`); }
  if (f.to) { p.push(f.to); w.push(`d.out_date <= $${p.length}::date`); }
  for (const word of f.q.split(/\s+/).filter(Boolean).slice(0, 5)) { p.push(`%${word.replace(/[%_\\]/g, "")}%`); w.push(`(name_match(c.name, $${p.length}) OR d.challan_out_no ILIKE $${p.length} OR d.invoice_no ILIKE $${p.length} OR d.remarks ILIKE $${p.length})`); }
  p.push(f.n + 1);
  return query<DispRow>(
    `SELECT d.id, d.challan_out_no AS challan, d.out_date::text AS d, d.invoice_no, d.remarks, (SELECT count(*)::int FROM jw_dispatch_lines l WHERE l.dispatch_id=d.id) AS n, c.name AS company, d.client_id
     FROM jw_dispatches d JOIN clients c ON c.id=d.client_id WHERE ${w.join(" AND ")} ORDER BY d.out_date DESC NULLS LAST, d.id DESC LIMIT $${p.length}`, p);
}

/** How many each folder holds for one company, for the slim row of folders on the company page. */
export async function companyFolderCounts(id: number) {
  const r = await query<{ ne: number; nc: number; nq: number; nrev: number; npi: number; npo: number; nadv: number; npay: number; nti: number; nbal: number; ndisp: number; nch: number }>(
    `SELECT
       (SELECT count(*)::int FROM enquiries e WHERE e.client_id=$1 AND e.duplicate_of IS NULL AND e.binned_at IS NULL) AS ne,
       (SELECT count(*)::int FROM enquiry_costings k JOIN enquiries e ON e.id=k.enquiry_id WHERE e.client_id=$1 AND e.duplicate_of IS NULL) AS nc,
       (SELECT count(DISTINCT (q.enquiry_id, regexp_replace(q.quote_no, ' \\(outside app.*$', '')))::int FROM quotes q JOIN enquiries e ON e.id=q.enquiry_id WHERE e.client_id=$1 AND e.duplicate_of IS NULL AND NOT q.is_test) AS nq,
       (SELECT count(*)::int FROM quotes q JOIN enquiries e ON e.id=q.enquiry_id WHERE e.client_id=$1 AND e.duplicate_of IS NULL AND NOT q.is_test AND q.revision > 0 AND q.revision < 90) AS nrev,
       (SELECT count(DISTINCT ${piKeySql("p")})::int FROM proforma_invoices p JOIN enquiries e ON e.id=p.enquiry_id WHERE e.client_id=$1 AND e.duplicate_of IS NULL) AS npi,
       (SELECT count(*)::int FROM purchase_orders o JOIN enquiries e ON e.id=o.enquiry_id WHERE e.client_id=$1 AND e.duplicate_of IS NULL) AS npo,
       (SELECT count(*)::int FROM payments y JOIN enquiries e ON e.id=y.enquiry_id WHERE e.client_id=$1 AND e.duplicate_of IS NULL AND y.reference ILIKE 'Advance%') AS nadv,
       (SELECT count(*)::int FROM payments y JOIN enquiries e ON e.id=y.enquiry_id WHERE e.client_id=$1 AND e.duplicate_of IS NULL) AS npay,
       (SELECT count(*)::int FROM invoices i JOIN enquiries e ON e.id=i.enquiry_id WHERE e.client_id=$1 AND e.duplicate_of IS NULL) AS nti,
       (SELECT count(*)::int FROM invoices i JOIN enquiries e ON e.id=i.enquiry_id WHERE e.client_id=$1 AND e.duplicate_of IS NULL AND NOT COALESCE(i.settled,false) AND COALESCE(i.open_amount, i.amount, 0) > 0) AS nbal,
       (SELECT count(*)::int FROM jw_dispatches d WHERE d.client_id=$1) AS ndisp,
       (SELECT count(*)::int FROM jobcards j WHERE j.client_id=$1) AS nch`, [id]);
  return r[0];
}
