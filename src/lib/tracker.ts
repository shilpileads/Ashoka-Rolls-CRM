import { query } from "./db";
import { cached, keyOf } from "./cache";
import { ctx, type Filters } from "./dashboardData";

// The client master tracker: one row per enquiry following the whole journey left to right,
// the same shape as the Format / Journey sheet (client -> enquiry -> roll -> quote 1 -> revised -> PO -> PI -> invoice -> payment).
export interface TrackerRow {
  id: number; enquiry_no: string; enquiry_date: string | null; enquiry_type: string; jobwork_types: string | null; subject: string | null;
  stage: string; status: string; lost_reason: string | null; next_followup: string | null; overdue: boolean;
  client_id: number; client: string; client_code: string | null; location: string | null; market: string | null; ctype: string | null; industry: string | null; manager: string | null;
  roll_type: string | null; coating: string | null; dia: number | null; fl: number | null; qty: number | null; rolls: number;
  q1_id: number | null; q1_no: string | null; q1_date: string | null; q1_val: number | null; q1_status: string | null;
  q2_id: number | null; q2_no: string | null; q2_date: string | null; q2_val: number | null; q2_rev: number | null;
  po_no: string | null; po_date: string | null; po_val: number | null;
  pi_no: string | null; pi_date: string | null; pi_amt: number | null;
  inv_no: string | null; inv_date: string | null; inv_amt: number | null;
  paid_on: string | null; paid_amt: number | null;
  mails: number; docs: number;
}

const OVERDUE = `(e.stage = 'enquiry' AND e.status='open' AND e.enquiry_date >= current_date - 30 AND now() >
  e.received_at + (COALESCE((SELECT value FROM settings WHERE key='quote_due_hours'),'48')::int || ' hours')::interval)`;

const ENQ_FROM = `
  FROM enquiries e
  JOIN clients c ON c.id = e.client_id
  LEFT JOIN app_users u ON u.id = e.sales_manager_id
  LEFT JOIN LATERAL (SELECT roll_type, coating, dia, fl, qty, (SELECT count(*) FROM enquiry_rolls x WHERE x.enquiry_id=e.id) AS n
                     FROM enquiry_rolls WHERE enquiry_id = e.id ORDER BY line_no LIMIT 1) r ON true
  LEFT JOIN LATERAL (SELECT id, quote_no, quote_date, subtotal, status FROM quotes WHERE enquiry_id = e.id ORDER BY revision ASC, id ASC LIMIT 1) q1 ON true
  LEFT JOIN LATERAL (SELECT id, quote_no, quote_date, subtotal, revision FROM quotes WHERE enquiry_id = e.id AND revision > 0 ORDER BY revision DESC, id DESC LIMIT 1) q2 ON true
  LEFT JOIN LATERAL (SELECT string_agg(po_no, '; ') AS po_no, min(po_date) AS po_date, sum(value) AS val FROM purchase_orders WHERE enquiry_id = e.id) po ON true
  LEFT JOIN LATERAL (SELECT string_agg(pi_no, '; ') AS pi_no, min(pi_date) AS pi_date, sum(amount) AS amt FROM proforma_invoices WHERE enquiry_id = e.id) pi ON true
  LEFT JOIN LATERAL (SELECT string_agg(invoice_no, '; ') AS inv_no, min(invoice_date) AS inv_date, sum(amount) AS amt FROM invoices WHERE enquiry_id = e.id) inv ON true
  LEFT JOIN LATERAL (SELECT max(paid_on) AS paid_on, sum(amount) AS amt FROM payments WHERE enquiry_id = e.id) pay ON true`;

async function _trackerRows(f: Filters, opts: { q?: string; limit?: number; offset?: number; stage?: string; status?: string } = {}) {
  const c = ctx(f);
  const extra: string[] = [];
  if (opts.q) { extra.push(`(name_match(c.name, ${c.add(`%${opts.q}%`)}) OR e.enquiry_no ILIKE ${c.add(`%${opts.q}%`)} OR e.subject ILIKE ${c.add(`%${opts.q}%`)} OR q1.quote_no ILIKE ${c.add(`%${opts.q}%`)} OR EXISTS (SELECT 1 FROM proforma_invoices pq WHERE pq.enquiry_id=e.id AND pq.pi_no ILIKE ${c.add(`%${opts.q}%`)}) OR po.po_no ILIKE ${c.add(`%${opts.q}%`)})`); }
  if (opts.stage) extra.push(`e.stage = ${c.add(opts.stage)}`);
  if (opts.status) extra.push(`e.status = ${c.add(opts.status)}`);
  const where = c.where(...extra, ...c.range("e.enquiry_date"));
  const count = await query<{ n: number }>(`SELECT count(*)::int AS n ${ENQ_FROM} ${where}`, c.p);
  const lim = opts.limit ?? 100;
  const rows = await query<TrackerRow>(
    `SELECT e.id, COALESCE(NULLIF(e.client_ref,''), left(regexp_replace(COALESCE(e.subject,''), '[ ]*[|].*$', ''), 50), 'Enquiry') AS enquiry_no, e.enquiry_date::text AS enquiry_date, e.enquiry_type, e.jobwork_types, e.subject, e.stage, e.status, e.lost_reason,
            e.next_followup::text AS next_followup, ${OVERDUE} AS overdue,
            c.id AS client_id, c.name AS client, c.client_code, c.serviced_from AS location, c.market_type AS market, c.customer_type AS ctype, c.industry, u.name AS manager,
            r.roll_type, r.coating, r.dia, r.fl, r.qty, COALESCE(r.n, 0)::int AS rolls,
            q1.id AS q1_id, q1.quote_no AS q1_no, q1.quote_date::text AS q1_date, q1.subtotal::float8 AS q1_val, q1.status AS q1_status,
            q2.id AS q2_id, q2.quote_no AS q2_no, q2.quote_date::text AS q2_date, q2.subtotal::float8 AS q2_val, q2.revision AS q2_rev,
            po.po_no, po.po_date::text AS po_date, po.val::float8 AS po_val,
            pi.pi_no, pi.pi_date::text AS pi_date, pi.amt::float8 AS pi_amt,
            inv.inv_no, inv.inv_date::text AS inv_date, inv.amt::float8 AS inv_amt,
            pay.paid_on::text AS paid_on, pay.amt::float8 AS paid_amt,
            (SELECT count(*)::int FROM emails m WHERE m.enquiry_id = e.id) AS mails,
            (SELECT count(*)::int FROM documents d WHERE d.enquiry_id = e.id) AS docs
     ${ENQ_FROM} ${where}
     ORDER BY e.enquiry_date DESC NULLS LAST, e.id DESC LIMIT ${lim} OFFSET ${opts.offset ?? 0}`, c.p);
  return { rows, total: count[0]?.n ?? 0 };
}

export interface ClientRow {
  id: number; name: string; client_code: string | null; location: string | null; market: string | null; ctype: string | null; industry: string | null; state: string | null;
  enquiries: number; open: number; won: number; last_enquiry: string | null; first_enquiry: string | null;
  quoted: number; won_value: number; invoiced: number; received: number; contacts: number; mails: number; last_mail: string | null; manager: string | null;
}

/** One row per client: the "client master" view. */
async function _clientRows(f: Filters, opts: { q?: string; limit?: number; offset?: number } = {}) {
  const c = ctx(f);
  const extra: string[] = [];
  if (opts.q) extra.push(`name_match(c.name, ${c.add(`%${opts.q}%`)})`);
  const where = c.where(...extra, ...c.range("e.enquiry_date"));
  const sql = `
    SELECT c.id, c.name, c.client_code, c.serviced_from AS location, c.market_type AS market, c.customer_type AS ctype, c.industry, c.state,
           count(e.id)::int AS enquiries,
           count(e.id) FILTER (WHERE e.status='open')::int AS open,
           count(e.id) FILTER (WHERE e.status='won')::int AS won,
           max(e.enquiry_date)::text AS last_enquiry, min(e.enquiry_date)::text AS first_enquiry,
           COALESCE(sum((SELECT sum(l.qty*l.unit_price) FROM quote_lines l JOIN quotes q ON q.id=l.quote_id
                         WHERE q.enquiry_id=e.id AND q.revision=(SELECT max(revision) FROM quotes WHERE enquiry_id=e.id))),0)::float8 AS quoted,
           COALESCE(sum(CASE WHEN e.status='won' THEN COALESCE((SELECT sum(po.value) FROM purchase_orders po WHERE po.enquiry_id=e.id),
                         (SELECT sum(l.qty*l.unit_price) FROM quote_lines l JOIN quotes q ON q.id=l.quote_id
                           WHERE q.enquiry_id=e.id AND q.revision=(SELECT max(revision) FROM quotes WHERE enquiry_id=e.id)),0) END),0)::float8 AS won_value,
           COALESCE(sum((SELECT sum(i.amount) FROM invoices i WHERE i.enquiry_id=e.id)),0)::float8 AS invoiced,
           COALESCE(sum((SELECT sum(p.amount) FROM payments p WHERE p.enquiry_id=e.id)),0)::float8 AS received,
           (SELECT count(*)::int FROM contacts ct WHERE ct.client_id=c.id) AS contacts,
           (SELECT count(*)::int FROM emails m WHERE m.client_id=c.id) AS mails,
           (SELECT max(m.sent_at)::text FROM emails m WHERE m.client_id=c.id) AS last_mail,
           (SELECT u2.name FROM enquiries e2 JOIN app_users u2 ON u2.id=e2.sales_manager_id WHERE e2.client_id=c.id GROUP BY u2.name ORDER BY count(*) DESC LIMIT 1) AS manager
    FROM clients c
    LEFT JOIN enquiries e ON e.client_id = c.id
    ${where}
    GROUP BY c.id
    ORDER BY enquiries DESC, c.name
    LIMIT ${opts.limit ?? 100} OFFSET ${opts.offset ?? 0}`;
  const rows = await query<ClientRow>(sql, c.p);
  const cnt = await query<{ n: number }>(
    `SELECT count(DISTINCT c.id)::int AS n FROM clients c LEFT JOIN enquiries e ON e.client_id=c.id ${where}`, c.p);
  return { rows, total: cnt[0]?.n ?? 0 };
}

export const trackerRows = (...a: Parameters<typeof _trackerRows>): ReturnType<typeof _trackerRows> =>
  cached("trackerRows:" + keyOf(a), 900_000, () => _trackerRows(...a));

export const clientRows = (...a: Parameters<typeof _clientRows>): ReturnType<typeof _clientRows> =>
  cached("clientRows:" + keyOf(a), 900_000, () => _clientRows(...a));
