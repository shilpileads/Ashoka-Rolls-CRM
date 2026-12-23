import { query, one } from "./db";
import { cached, keyOf } from "./cache";
import { segCond } from "./dashboardData";

export interface EnquiryRow {
  id: number; enquiry_no: string; client_id: number; client_name: string; client_code: string | null;
  enquiry_date: string; enquiry_type: string; jobwork_types: string | null; subject: string | null;
  stage: string; status: string; sales_manager_id: number | null; manager: string | null;
  due_at: string | null; overdue: boolean; next_followup: string | null; quotes: number; last_quote_no: string | null;
  value: number | null;
}

const ENQ_SELECT = `
  SELECT e.id, COALESCE(NULLIF(e.client_ref,''), left(regexp_replace(COALESCE(e.subject,''), '[ ]*[|].*$', ''), 50), 'Enquiry') AS enquiry_no, e.client_id, c.name || COALESCE(' / ' || NULLIF(c.aka,''), '') AS client_name, c.client_code,
         e.enquiry_date::text AS enquiry_date, e.enquiry_type, e.jobwork_types, e.subject,
         e.stage, e.status, e.sales_manager_id, u.name AS manager,
         (e.received_at + (COALESCE((SELECT value FROM settings WHERE key='quote_due_hours'),'48')::int || ' hours')::interval)::text AS due_at,
         (e.stage = 'enquiry' AND e.status='open' AND e.enquiry_date >= current_date - 30 AND now() >
            e.received_at + (COALESCE((SELECT value FROM settings WHERE key='quote_due_hours'),'48')::int || ' hours')::interval) AS overdue,
         e.next_followup::text AS next_followup,
         (SELECT count(*)::int FROM quotes q WHERE q.enquiry_id = e.id) AS quotes,
         (SELECT q.quote_no FROM quotes q WHERE q.enquiry_id = e.id ORDER BY q.revision DESC, q.id DESC LIMIT 1) AS last_quote_no,
         (SELECT sum(l.qty*l.unit_price) FROM quote_lines l JOIN quotes q ON q.id=l.quote_id
            WHERE q.enquiry_id=e.id AND q.revision = (SELECT max(revision) FROM quotes WHERE enquiry_id=e.id))::float8 AS value
  FROM enquiries e
  JOIN clients c ON c.id = e.client_id
  LEFT JOIN app_users u ON u.id = e.sales_manager_id`;

type Many = string | string[] | undefined;
const asList = (v: Many): string[] => (v === undefined || v === "" ? [] : Array.isArray(v) ? v.filter(Boolean) : [v]);

import { JOURNEY_SQL, JOURNEY_LABEL, LEAD_BUCKET_SQL } from "./journey";
export { JOURNEY_SQL, JOURNEY_LABEL };

type EnqOpts = { bucket?: Many; journey?: string; q?: string; stage?: string; type?: Many; manager?: Many; status?: string; location?: Many; market?: Many; ctype?: Many; overdue?: boolean; followup?: boolean; lost?: string; industry?: Many; jw?: Many; client?: Many; tally?: Many; from?: string; to?: string; invoiced?: boolean; limit?: number } & { offset?: number };

function buildEnqWhere(opts: EnqOpts) {
  const w: string[] = [];
  const p: unknown[] = [];
  if (opts.q) { p.push(`%${opts.q}%`); w.push(`(name_match(c.name, $${p.length}) OR EXISTS (SELECT 1 FROM client_aliases ca WHERE ca.client_id=c.id AND name_match(ca.alias, $${p.length})) OR e.enquiry_no ILIKE $${p.length} OR e.ref ILIKE $${p.length} OR e.subject ILIKE $${p.length})`); }
  if (opts.stage) { p.push(opts.stage); w.push(`e.stage = $${p.length}`); }
  if (opts.journey && JOURNEY_SQL[opts.journey]) w.push(JOURNEY_SQL[opts.journey]);
  if (asList(opts.bucket).length) { p.push(asList(opts.bucket)); w.push(`(NOT c.in_tally AND ${LEAD_BUCKET_SQL} = ANY($${p.length}::text[]))`); }
  if (asList(opts.tally).length === 1 && ["in", "out"].includes(asList(opts.tally)[0])) w.push(asList(opts.tally)[0] === 'in' ? `c.in_tally` : `NOT c.in_tally`);
  if (asList(opts.client).length) { p.push(asList(opts.client).map((x) => parseInt(x, 10))); w.push(`e.client_id = ANY($${p.length}::int[])`); }
  if (asList(opts.jw).length) { p.push(asList(opts.jw).map((x) => `%${x}%`)); w.push(`e.jobwork_types ILIKE ANY($${p.length}::text[])`); }
  if (asList(opts.type).length) { p.push(asList(opts.type)); w.push(`e.enquiry_type = ANY($${p.length}::text[])`); }
  if (asList(opts.manager).length) { p.push(asList(opts.manager).map((x) => parseInt(x, 10))); w.push(`e.sales_manager_id = ANY($${p.length}::int[])`); }
  if (opts.status) { p.push(opts.status); w.push(`e.status = $${p.length}`); }
  if (opts.overdue) w.push(`(e.stage = 'enquiry' AND e.status='open' AND e.enquiry_date >= current_date - 30 AND now() > e.received_at + (COALESCE((SELECT value FROM settings WHERE key='quote_due_hours'),'48')::int || ' hours')::interval)`);
  if (opts.followup) w.push(`(e.status='open' AND e.next_followup IS NOT NULL AND e.next_followup <= current_date + 3)`);
  if (opts.lost) { p.push(`%${opts.lost}%`); w.push(`(e.status='lost' AND COALESCE(e.lost_reason,'') ILIKE $${p.length})`); }
  if (asList(opts.industry).length) { p.push(asList(opts.industry)); w.push(`c.industry = ANY($${p.length}::text[])`); }
  if (opts.from) { p.push(opts.from); w.push(`e.enquiry_date >= $${p.length}::date`); }
  if (opts.to) { p.push(opts.to); w.push(`e.enquiry_date <= $${p.length}::date`); }
  if (opts.invoiced) w.push(`EXISTS (SELECT 1 FROM invoices i WHERE i.enquiry_id=e.id)`);
  if (asList(opts.location).length) w.push(`(${segCond("c.serviced_from", asList(opts.location), (v) => { p.push(v); return `$${p.length}`; })} AND c.in_tally)`);
  if (asList(opts.market).length) w.push(segCond("c.market_type", asList(opts.market), (v) => { p.push(v); return `$${p.length}`; }));
  if (asList(opts.ctype).length) { p.push(asList(opts.ctype)); w.push(`c.customer_type = ANY($${p.length}::text[])`); }
  w.push("NOT c.hidden", "e.duplicate_of IS NULL");
  const where = "WHERE " + w.join(" AND ");
  return { where, p };
}

async function _listEnquiries(opts: EnqOpts = {}) {
  const { where, p } = buildEnqWhere(opts);
  return query<EnquiryRow>(`${ENQ_SELECT} ${where} ORDER BY e.enquiry_date DESC NULLS LAST, e.id DESC LIMIT ${opts.limit ?? 500} OFFSET ${opts.offset ?? 0}`, p);
}

async function _countEnquiries(opts: EnqOpts = {}) {
  const { where, p } = buildEnqWhere(opts);
  const r = await query<{ n: number }>(
    `SELECT count(*)::int AS n FROM enquiries e JOIN clients c ON c.id = e.client_id ${where}`, p);
  return r[0]?.n ?? 0;
}

export async function getEnquiry(id: number) {
  return one<EnquiryRow & Record<string, unknown>>(`${ENQ_SELECT} WHERE e.id = $1`, [id]);
}

/** Sales managers only (approvers Mohit / Shilpi are not shown as managers). */
async function _listSalesManagers() {
  return query<{ id: number; name: string; role: string; active: boolean }>("SELECT id,name,role,active FROM app_users WHERE active AND role='sales' ORDER BY id");
}

async function _listUsers() {
  return query<{ id: number; name: string; role: string; active: boolean }>("SELECT id,name,role,active FROM app_users WHERE active ORDER BY id");
}

export async function dashboard() {
  const [kpi] = await query<{
    open: number; pending_approval: number; unquoted: number; overdue: number; quoted_30: number; quoted_value: number; won_value: number; pos: number; quoted_total: number; enquiries_total: number;
  }>(`
    SELECT
      (SELECT count(*)::int FROM enquiries WHERE status='open') AS open,
      (SELECT count(*)::int FROM quotes WHERE status='pending_approval') AS pending_approval,
      (SELECT count(*)::int FROM enquiries WHERE status='open' AND stage='enquiry') AS unquoted,
      (SELECT count(*)::int FROM enquiries e WHERE status='open' AND stage='enquiry' AND e.enquiry_date >= current_date - 30 AND now() >
          e.received_at + (COALESCE((SELECT value FROM settings WHERE key='quote_due_hours'),'48')::int || ' hours')::interval) AS overdue,
      (SELECT count(DISTINCT enquiry_id)::int FROM quotes WHERE quote_date >= current_date - 30) AS quoted_30,
      COALESCE((SELECT sum(l.qty*l.unit_price) FROM quote_lines l JOIN quotes q ON q.id=l.quote_id
                WHERE q.quote_date >= current_date - 30 AND q.revision=(SELECT max(revision) FROM quotes WHERE enquiry_id=q.enquiry_id)),0)::float8 AS quoted_value,
      COALESCE((SELECT sum(COALESCE(
                  (SELECT sum(po.value) FROM purchase_orders po WHERE po.enquiry_id=e.id),
                  (SELECT sum(l.qty*l.unit_price) FROM quote_lines l JOIN quotes q ON q.id=l.quote_id
                    WHERE q.enquiry_id=e.id AND q.revision=(SELECT max(revision) FROM quotes WHERE enquiry_id=e.id)), 0))
                FROM enquiries e WHERE e.status='won'),0)::float8 AS won_value,
      (SELECT count(*)::int FROM enquiries WHERE status='won') AS pos,
      (SELECT count(*)::int FROM enquiries WHERE stage NOT IN ('enquiry','lost')) AS quoted_total,
      (SELECT count(*)::int FROM enquiries) AS enquiries_total
  `);
  const byStage = await query<{ stage: string; n: number }>("SELECT stage, count(*)::int AS n FROM enquiries GROUP BY stage");
  const byManager = await query<{ id: number | null; manager: string | null; open: number; unquoted: number; total: number }>(`
    SELECT u.id AS id, u.name AS manager,
           count(*) FILTER (WHERE e.status='open')::int AS open,
           count(*) FILTER (WHERE e.status='open' AND e.stage='enquiry')::int AS unquoted,
           count(*)::int AS total
    FROM enquiries e LEFT JOIN app_users u ON u.id=e.sales_manager_id GROUP BY u.id, u.name ORDER BY total DESC`);
  const monthly = await query<{ m: string; enquiries: number; quotes: number }>(`
    WITH months AS (SELECT to_char(d,'YYYY-MM') AS m FROM generate_series(date_trunc('month', now()) - interval '5 months', date_trunc('month', now()), interval '1 month') d)
    SELECT m.m,
      (SELECT count(*)::int FROM enquiries e WHERE to_char(e.enquiry_date,'YYYY-MM')=m.m) AS enquiries,
      (SELECT count(*)::int FROM quotes q WHERE q.revision=0 AND to_char(q.quote_date,'YYYY-MM')=m.m) AS quotes
    FROM months m ORDER BY m.m`);
  const lost = await query<{ reason: string; n: number }>(
    "SELECT COALESCE(NULLIF(trim(regexp_replace(lost_reason,'\s*[0-9]{1,2}[/.-][0-9]{1,2}[/.-][0-9]{2,4}','','g')),''),'Not recorded') AS reason, count(*)::int AS n FROM enquiries WHERE status='lost' GROUP BY 1 ORDER BY n DESC LIMIT 6");
  const byType = await query<{ enquiry_type: string; n: number }>("SELECT enquiry_type, count(*)::int AS n FROM enquiries GROUP BY 1");
  const topClients = await query<{ id: number; name: string; n: number; value: number }>(`
    SELECT c.id, c.name, count(DISTINCT e.id)::int AS n, COALESCE(sum(CASE WHEN e.status='won' THEN COALESCE((SELECT sum(po.value) FROM purchase_orders po WHERE po.enquiry_id=e.id),
              (SELECT sum(l.qty*l.unit_price) FROM quote_lines l JOIN quotes q ON q.id=l.quote_id WHERE q.enquiry_id=e.id
                 AND q.revision=(SELECT max(revision) FROM quotes WHERE enquiry_id=e.id)),0) END),0)::float8 AS value
    FROM clients c JOIN enquiries e ON e.client_id=c.id
    GROUP BY c.id, c.name ORDER BY value DESC, n DESC LIMIT 8`);
  const followups = await query<EnquiryRow>(`${ENQ_SELECT} WHERE e.status='open' AND e.next_followup IS NOT NULL AND e.next_followup <= current_date + 3 ORDER BY e.next_followup LIMIT 8`);
  const needsReview = await one<{ n: number }>("SELECT count(*)::int AS n FROM emails WHERE needs_review");
  return { kpi, byStage, byManager, monthly, lost, byType, topClients, followups, needsReview: needsReview?.n ?? 0 };
}

/** Distinct values for the segment filters (location, market, customer type). */
async function _segmentOptions() {
  const [loc, mkt, ct] = await Promise.all([
    query<{ v: string }>("SELECT DISTINCT serviced_from AS v FROM clients WHERE serviced_from IS NOT NULL AND serviced_from<>'' ORDER BY 1"),
    query<{ v: string }>("SELECT DISTINCT market_type AS v FROM clients WHERE market_type IS NOT NULL AND market_type<>'' ORDER BY 1"),
    query<{ v: string }>("SELECT DISTINCT customer_type AS v FROM clients WHERE customer_type IS NOT NULL AND customer_type<>'' ORDER BY 1"),
  ]);
  return { locations: loc.map((r) => r.v), markets: mkt.map((r) => r.v), ctypes: ct.map((r) => r.v) };
}

/** All clients, for the dashboard's client search box. */
async function _listClientsForPicker() {
  // real customers (Tally) first, then leads; hidden / not-a-company records never appear
  return query<{ id: number; name: string; in_tally: boolean; city: string | null; state: string | null }>(
    "SELECT id, name, in_tally, city, state FROM clients WHERE NOT hidden AND NOT not_a_company ORDER BY in_tally DESC, lower(name)");
}

export const listEnquiries = (...a: Parameters<typeof _listEnquiries>): ReturnType<typeof _listEnquiries> =>
  cached("listEnquiries:" + keyOf(a), 900_000, () => _listEnquiries(...a));

export const segmentOptions = (...a: Parameters<typeof _segmentOptions>): ReturnType<typeof _segmentOptions> =>
  cached("segmentOptions:" + keyOf(a), 900_000, () => _segmentOptions(...a));

export const listClientsForPicker = (...a: Parameters<typeof _listClientsForPicker>): ReturnType<typeof _listClientsForPicker> =>
  cached("listClientsForPicker:" + keyOf(a), 900_000, () => _listClientsForPicker(...a));

export const listSalesManagers = (...a: Parameters<typeof _listSalesManagers>): ReturnType<typeof _listSalesManagers> =>
  cached("listSalesManagers:" + keyOf(a), 900_000, () => _listSalesManagers(...a));

export const listUsers = (...a: Parameters<typeof _listUsers>): ReturnType<typeof _listUsers> =>
  cached("listUsers:" + keyOf(a), 900_000, () => _listUsers(...a));

export const countEnquiries = (...a: Parameters<typeof _countEnquiries>): ReturnType<typeof _countEnquiries> =>
  cached("countEnquiries:" + keyOf(a), 900_000, () => _countEnquiries(...a));

/** Leads by bucket: active / dormant (no activity for 12 months, or parked) / lost. */
export async function leadBucketCounts() {
  const rows = await cached("leadBucketCounts", 600_000, () => query<{ b: string; n: number }>(
    `SELECT ${LEAD_BUCKET_SQL} AS b, count(*)::int AS n FROM clients c WHERE NOT c.hidden AND NOT c.in_tally AND NOT c.not_a_company GROUP BY 1`));
  const g = (k: string) => rows.find((r) => r.b === k)?.n ?? 0;
  return { active: g("active"), dormant: g("dormant"), lost: g("lost") };
}

/** Client head-counts for the dashboard / Clients page. lead: new = never in Tally and not a spelling variant; match = probably a Tally company under another name; check = not a company name. */
export async function clientStats(f: { location?: string[]; market?: string[]; states?: string[]; from?: string | null; to?: string | null; withEnquiry?: boolean } = {}) {
  const loc = f.location ?? [], mkt = f.market ?? [], states = f.states ?? [];
  const from = f.from ?? null, to = f.to ?? null;
  // with a period, a company counts when it had an enquiry, order, invoice or payment in that period
  const active = from || to
    ? `AND EXISTS (SELECT 1 FROM enquiries e WHERE e.client_id=c.id AND e.duplicate_of IS NULL AND (
         (($1::date IS NULL OR e.enquiry_date >= $1::date) AND ($2::date IS NULL OR e.enquiry_date <= $2::date))
         OR EXISTS (SELECT 1 FROM purchase_orders x WHERE x.enquiry_id=e.id AND ($1::date IS NULL OR x.po_date >= $1::date) AND ($2::date IS NULL OR x.po_date <= $2::date))
         OR EXISTS (SELECT 1 FROM invoices x WHERE x.enquiry_id=e.id AND ($1::date IS NULL OR x.invoice_date >= $1::date) AND ($2::date IS NULL OR x.invoice_date <= $2::date))
         OR EXISTS (SELECT 1 FROM payments x WHERE x.enquiry_id=e.id AND ($1::date IS NULL OR x.paid_on >= $1::date) AND ($2::date IS NULL OR x.paid_on <= $2::date))))`
    : f.withEnquiry ? `AND EXISTS (SELECT 1 FROM enquiries e WHERE e.client_id=c.id AND e.duplicate_of IS NULL)` : ""; // withEnquiry: only companies that have at least one enquiry or invoice
  const rows = await cached("clientStats:" + keyOf([from, to, !!f.withEnquiry]), 900_000, () => query<{ loc: string; mkt: string; state: string; ordered: boolean; n: number }>(
    `WITH pend AS (SELECT DISTINCT candidate_client_id AS id FROM tally_suggestions WHERE status='pending'),
          won AS (SELECT DISTINCT e.client_id AS id FROM enquiries e WHERE e.status='won' OR EXISTS (SELECT 1 FROM purchase_orders p WHERE p.enquiry_id=e.id))
     SELECT COALESCE(NULLIF(c.serviced_from,''),'none') AS loc, COALESCE(NULLIF(c.market_type,''),'none') AS mkt,
            CASE WHEN c.in_tally THEN 'tally' WHEN c.not_a_company THEN 'check' WHEN c.id IN (SELECT id FROM pend) THEN 'match' ELSE 'new' END AS state,
            (c.id IN (SELECT id FROM won)) AS ordered,
            count(*)::int AS n
     FROM clients c WHERE NOT c.hidden ${active} GROUP BY 1,2,3,4`, from || to ? [from, to] : []));
  // every button's count follows all the OTHER selected filters (its own group is left open so you can see the alternatives)
  const locOk = (r: { loc: string }) => !loc.length || loc.includes(r.loc);
  const mktOk = (r: { mkt: string }) => !mkt.length || mkt.includes(r.mkt);
  const stOk = (r: { state: string }) =>
    states.length === 0 ? r.state !== "check" : states.includes(r.state) || (states.includes("out") && (r.state === "new" || r.state === "match"));
  // Location is a property of clients (in Tally) only: leads are not split or filtered by location.
  const locRow = (r: { loc: string; state: string }) => !loc.length || (r.state === "tally" && loc.includes(r.loc));
  // lead counts ignore the location selection (leads have no location split); clients follow it
  const sum = (st?: string) => rows.filter((r) => (r.state === "tally" ? locRow(r) : true) && mktOk(r) && (st ? r.state === st : r.state !== "check")).reduce((a, r) => a + r.n, 0);
  const byLoc: Record<string, number> = {}, byMkt: Record<string, number> = {};
  for (const r of rows) {
    if (r.state === "tally" && mktOk(r)) byLoc[r.loc] = (byLoc[r.loc] ?? 0) + r.n;
    if (locRow(r) && stOk(r)) byMkt[r.mkt] = (byMkt[r.mkt] ?? 0) + r.n;
  }
  const scoped = rows.filter((r) => locRow(r) && mktOk(r) && stOk(r)).reduce((a, r) => a + r.n, 0);
  // leads that already have an order on file (they bought, but are not on the Tally debtor list)
  const orderedLeads = rows.filter((r) => (r.state === "new" || r.state === "match") && r.ordered && mktOk(r)).reduce((a, r) => a + r.n, 0);
  return { tally: sum("tally"), new: sum("new"), match: sum("match"), check: sum("check"), total: sum(), scoped, byLoc, byMkt, orderedLeads };
}
