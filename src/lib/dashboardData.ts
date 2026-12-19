import { query } from "./db";
import { cached, keyOf } from "./cache";
import { JOURNEY_SQL, LEAD_BUCKET_SQL } from "./journey";
import { rollerCondition } from "./rollerSearch";

export interface Filters {
  from?: string | null; to?: string | null;
  location?: string[]; market?: string[]; industry?: string[]; ctype?: string[]; type?: string[]; manager?: string[]; jw?: string[]; client?: string[]; tally?: string[];
  bucket?: string[]; // leads only: active | dormant | lost
  rq?: string; // a roller: its name, coating, machine, drawing number or size (630x2900)
}

const OVERDUE = `(e.stage = 'enquiry' AND e.status='open' AND e.enquiry_date >= current_date - 30 AND now() >
  e.received_at + (COALESCE((SELECT value FROM settings WHERE key='quote_due_hours'),'48')::int || ' hours')::interval)`;

const LAST_QUOTE_VALUE = `(SELECT sum(l.qty*l.unit_price) FROM quote_lines l JOIN quotes q ON q.id=l.quote_id
   WHERE q.enquiry_id=e.id AND q.revision=(SELECT max(revision) FROM quotes WHERE enquiry_id=e.id))`;
const WON_VALUE = `COALESCE((SELECT sum(po.value) FROM purchase_orders po WHERE po.enquiry_id=e.id), ${LAST_QUOTE_VALUE}, 0)`;

/** `col IN (values)`, where the value "none" means the field is blank. */
export function segCond(col: string, vals: string[], add: (v: unknown) => string) {
  const real = vals.filter((x) => x !== "none");
  const parts: string[] = [];
  if (real.length) parts.push(`${col} = ANY(${add(real)}::text[])`);
  if (vals.includes("none")) parts.push(`(${col} IS NULL OR ${col}='')`);
  return `(${parts.join(" OR ")})`;
}

export function ctx(f: Filters) {
  const p: unknown[] = [];
  const add = (v: unknown) => { p.push(v); return `$${p.length}`; };
  const seg: string[] = ["NOT c.hidden", "e.duplicate_of IS NULL"];
  if (f.location?.length) seg.push(`(${segCond("c.serviced_from", f.location, add)} AND c.in_tally)`); // location = clients (in Tally) only
  if (f.market?.length) seg.push(segCond("c.market_type", f.market, add));
  if (f.industry?.length) seg.push(`c.industry = ANY(${add(f.industry)}::text[])`);
  if (f.ctype?.length) seg.push(`c.customer_type = ANY(${add(f.ctype)}::text[])`);
  if (f.tally?.length === 1 && (f.tally[0] === "in" || f.tally[0] === "out")) seg.push(f.tally[0] === 'in' ? `c.in_tally` : `NOT c.in_tally`);
  if (f.client?.length) seg.push(`e.client_id = ANY(${add(f.client.map((x) => parseInt(x, 10)))}::int[])`);
  if (f.bucket?.length) seg.push(`(NOT c.in_tally AND ${LEAD_BUCKET_SQL} = ANY(${add(f.bucket)}::text[]))`);
  if (f.jw?.length) seg.push(`e.jobwork_types ILIKE ANY(${add(f.jw.map((x) => `%${x}%`))}::text[])`);
  if (f.type?.length) seg.push(`e.enquiry_type = ANY(${add(f.type)}::text[])`);
  if (f.manager?.length) seg.push(`e.sales_manager_id = ANY(${add(f.manager.map((x) => parseInt(x, 10)))}::int[])`);
  if (f.rq?.trim()) { const cond = rollerCondition(f.rq, "e.id", add); if (cond) seg.push(cond); }
  const range = (col: string) => {
    const r: string[] = [];
    if (f.from) r.push(`${col} >= ${add(f.from)}::date`);
    if (f.to) r.push(`${col} <= ${add(f.to)}::date`);
    return r;
  };
  const where = (...extra: string[]) => {
    const all = [...seg, ...extra].filter(Boolean);
    return all.length ? "WHERE " + all.join(" AND ") : "";
  };
  return { p, add, seg, range, where };
}

async function _dashboardFor(f: Filters) {
  const run = async <T,>(build: (c: ReturnType<typeof ctx>) => string) => {
    const c = ctx(f);
    const sql = build(c);
    return query<T>(sql, c.p);
  };
  const FROM_E = "FROM enquiries e JOIN clients c ON c.id=e.client_id";

  const [counts] = await run<{ received: number; open: number; unquoted: number; overdue: number }>((c) => `
    SELECT count(*)::int AS received,
           count(*) FILTER (WHERE e.status='open')::int AS open,
           count(*) FILTER (WHERE e.status='open' AND e.stage='enquiry')::int AS unquoted,
           count(*) FILTER (WHERE ${OVERDUE})::int AS overdue
    ${FROM_E} ${c.where(...c.range("e.enquiry_date"))}`);

  // the quotation journey of the enquiries received in the period
  const [journey] = await run<Record<"to_quote" | "pending_send" | "with_manager" | "sent" | "po_awaited" | "po", number>>((c) => `
    SELECT ${Object.entries(JOURNEY_SQL).map(([k, sql]) => `count(*) FILTER (WHERE ${sql})::int AS ${k}`).join(",\n           ")}
    ${FROM_E} ${c.where(...c.range("e.enquiry_date"))}`);

  const [pend] = await run<{ n: number }>((c) => `
    SELECT count(*)::int AS n FROM quotes q JOIN enquiries e ON e.id=q.enquiry_id JOIN clients c ON c.id=e.client_id
    ${c.where("q.status='pending_approval'")}`);

  const [quoted] = await run<{ v: number; n: number }>((c) => `
    SELECT COALESCE(sum(l.qty*l.unit_price),0)::float8 AS v, count(DISTINCT q.enquiry_id)::int AS n
    FROM quote_lines l JOIN quotes q ON q.id=l.quote_id JOIN enquiries e ON e.id=q.enquiry_id JOIN clients c ON c.id=e.client_id
    ${c.where("q.revision=(SELECT max(revision) FROM quotes WHERE enquiry_id=q.enquiry_id)", ...c.range("q.quote_date"))}`);

  const [won] = await run<{ n: number; v: number }>((c) => `
    SELECT count(*)::int AS n, COALESCE(sum(${WON_VALUE}),0)::float8 AS v
    ${FROM_E}
    ${c.where("e.status='won'", ...c.range("COALESCE((SELECT min(po_date) FROM purchase_orders WHERE enquiry_id=e.id), e.enquiry_date)"))}`);

  const [inv] = await run<{ v: number; n: number }>((c) => `
    SELECT COALESCE(sum(i.amount),0)::float8 AS v, count(*)::int AS n
    FROM invoices i JOIN enquiries e ON e.id=i.enquiry_id JOIN clients c ON c.id=e.client_id
    ${c.where(...c.range("COALESCE(i.invoice_date, e.enquiry_date)"))}`);

  const [rec] = await run<{ v: number; n: number }>((c) => `
    SELECT COALESCE(sum(p.amount),0)::float8 AS v, count(*)::int AS n
    FROM payments p JOIN enquiries e ON e.id=p.enquiry_id JOIN clients c ON c.id=e.client_id
    ${c.where(...c.range("COALESCE(p.paid_on, e.enquiry_date)"))}`);

  // outstanding: latest ledger balance per client (Credflow statements) within 45 days of the newest statement;
  // falls back to invoiced - received when no ledger data exists
  const rc = ctx({ ...f, from: null, to: null, manager: [], type: [], jw: [] });
  rc.p.length = 0; // ctx() pre-registers filter params; this query binds its own
  const cc: string[] = ["NOT c.hidden"];
  if (f.location?.length) cc.push(`(${segCond("c.serviced_from", f.location, rc.add)} AND c.in_tally)`);
  if (f.market?.length) cc.push(segCond("c.market_type", f.market, rc.add));
  if (f.industry?.length) cc.push(`c.industry = ANY(${rc.add(f.industry)}::text[])`);
  if (f.ctype?.length) cc.push(`c.customer_type = ANY(${rc.add(f.ctype)}::text[])`);
  if (f.tally?.length === 1 && (f.tally[0] === "in" || f.tally[0] === "out")) cc.push(f.tally[0] === "in" ? "c.in_tally" : "NOT c.in_tally");
  if (f.client?.length) cc.push(`c.id = ANY(${rc.add(f.client.map((x) => parseInt(x, 10)))}::int[])`);
  const ledger = (await query<{ due: number; n: number; as_of: string | null }>(`
    WITH newest AS (SELECT max(as_of) AS m FROM receivables),
    latest AS (SELECT DISTINCT ON (client_id) client_id, balance_due, as_of FROM receivables ORDER BY client_id, as_of DESC)
    SELECT COALESCE(sum(l.balance_due),0)::float8 AS due, count(*)::int AS n, (SELECT m::text FROM newest) AS as_of
    FROM latest l JOIN clients c ON c.id = l.client_id
    WHERE l.as_of >= (SELECT m FROM newest) - 45 ${cc.length ? "AND " + cc.join(" AND ") : ""}`, rc.p))[0];
  const [owed] = await run<{ inv: number; paid: number }>((c) => `
    SELECT COALESCE(sum((SELECT COALESCE(sum(i.amount),0) FROM invoices i WHERE i.enquiry_id=e.id)),0)::float8 AS inv,
           COALESCE(sum((SELECT COALESCE(sum(p.amount),0) FROM payments p WHERE p.enquiry_id=e.id)),0)::float8 AS paid
    ${FROM_E} ${c.where()}`);

  const byStage = await run<{ stage: string; n: number }>((c) => `
    SELECT e.stage, count(*)::int AS n ${FROM_E} ${c.where(...c.range("e.enquiry_date"))} GROUP BY e.stage`);

  const byManager = await run<{ id: number | null; manager: string | null; open: number; unquoted: number; total: number; won: number }>((c) => `
    SELECT u.id AS id, u.name AS manager,
           count(*) FILTER (WHERE e.status='open')::int AS open,
           count(*) FILTER (WHERE e.status='open' AND e.stage='enquiry')::int AS unquoted,
           count(*)::int AS total,
           count(*) FILTER (WHERE e.status='won')::int AS won
    ${FROM_E} LEFT JOIN app_users u ON u.id=e.sales_manager_id ${c.where(...c.range("e.enquiry_date"))}
    GROUP BY u.id, u.name ORDER BY total DESC`);

  const topClients = await run<{ id: number; name: string; n: number; won_n: number; quoted: number; value: number }>((c) => `
    SELECT c.id, c.name, count(*)::int AS n,
           count(*) FILTER (WHERE e.status='won')::int AS won_n,
           COALESCE(sum(${LAST_QUOTE_VALUE}),0)::float8 AS quoted,
           COALESCE(sum(CASE WHEN e.status='won' THEN ${WON_VALUE} END),0)::float8 AS value
    ${FROM_E} ${c.where(...c.range("e.enquiry_date"))}
    GROUP BY c.id, c.name ORDER BY value DESC, quoted DESC, n DESC LIMIT 8`);

  const breakdown = async (expr: string) =>
    run<{ k: string; n: number; won: number }>((c) => `
      SELECT COALESCE(NULLIF(trim(${expr}),''),'Not set') AS k, count(*)::int AS n, count(*) FILTER (WHERE e.status='won')::int AS won
      ${FROM_E} ${c.where(...c.range("e.enquiry_date"))} GROUP BY 1 ORDER BY n DESC LIMIT 7`);
  const [byLocation, byMarket, byIndustry, byCtype] = await Promise.all([
    breakdown("c.serviced_from"), breakdown("c.market_type"), breakdown("c.industry"), breakdown("c.customer_type"),
  ]);

  const byType = await run<{ k: string; n: number }>((c) => `
    SELECT e.enquiry_type AS k, count(*)::int AS n ${FROM_E} ${c.where(...c.range("e.enquiry_date"))} GROUP BY 1 ORDER BY n DESC`);

  const lost = await run<{ reason: string; n: number }>((c) => `
    SELECT COALESCE(NULLIF(trim(regexp_replace(e.lost_reason,'\\s*[0-9]{1,2}[/.-][0-9]{1,2}[/.-][0-9]{2,4}','','g')),''),'Not recorded') AS reason, count(*)::int AS n
    ${FROM_E} ${c.where("e.status='lost'", ...c.range("e.enquiry_date"))} GROUP BY 1 ORDER BY n DESC LIMIT 6`);

  const followups = await run<{ id: number; enquiry_no: string; client_name: string; stage: string; next_followup: string }>((c) => `
    SELECT e.id, COALESCE(NULLIF(e.client_ref,''), left(regexp_replace(COALESCE(e.subject,''), '[ ]*[|].*$', ''), 50), 'Enquiry') AS enquiry_no, c.name AS client_name, e.stage, e.next_followup::text AS next_followup
    ${FROM_E} ${c.where("e.status='open'", "e.next_followup IS NOT NULL", "e.next_followup <= current_date + 3")}
    ORDER BY e.next_followup LIMIT 8`);

  return {
    counts, journey, pending: pend?.n ?? 0, quoted, won, inv, rec,
    outstanding: ledger && ledger.n > 0 ? ledger.due : Math.max(0, (owed?.inv ?? 0) - (owed?.paid ?? 0)),
    outstandingAsOf: ledger && ledger.n > 0 ? ledger.as_of : null,
    outstandingClients: ledger?.n ?? 0,
    byStage, byManager, topClients, byLocation, byMarket, byIndustry, byCtype, byType, lost, followups,
  };
}

async function _industryOptions() {
  return query<{ v: string; n: number }>(
    "SELECT industry AS v, count(*)::int AS n FROM clients WHERE industry IS NOT NULL AND industry<>'' GROUP BY industry ORDER BY n DESC, industry LIMIT 40");
}

export interface ManagerRow {
  id: number | null; manager: string | null;
  received: number; open: number; unquoted: number; overdue: number; quoted_n: number;
  quoted_value: number; won_n: number; won_value: number; invoiced: number; received_amt: number; avg_days_to_quote: number | null;
}

/** One row per sales manager for enquiries received in the period (plus segment filters). */
async function _managerScorecard(f: Filters): Promise<ManagerRow[]> {
  const c = ctx(f);
  const sql = `
    SELECT u.id AS id, u.name AS manager,
           count(*)::int AS received,
           count(*) FILTER (WHERE e.status='open')::int AS open,
           count(*) FILTER (WHERE e.status='open' AND e.stage='enquiry')::int AS unquoted,
           count(*) FILTER (WHERE ${OVERDUE})::int AS overdue,
           count(*) FILTER (WHERE EXISTS (SELECT 1 FROM quotes q WHERE q.enquiry_id=e.id))::int AS quoted_n,
           COALESCE(sum(${LAST_QUOTE_VALUE}),0)::float8 AS quoted_value,
           count(*) FILTER (WHERE e.status='won')::int AS won_n,
           COALESCE(sum(CASE WHEN e.status='won' THEN ${WON_VALUE} END),0)::float8 AS won_value,
           COALESCE(sum((SELECT sum(i.amount) FROM invoices i WHERE i.enquiry_id=e.id)),0)::float8 AS invoiced,
           COALESCE(sum((SELECT sum(p.amount) FROM payments p WHERE p.enquiry_id=e.id)),0)::float8 AS received_amt,
           avg((SELECT min(q.quote_date) FROM quotes q WHERE q.enquiry_id=e.id) - e.enquiry_date)::float8 AS avg_days_to_quote
    FROM enquiries e JOIN clients c ON c.id=e.client_id LEFT JOIN app_users u ON u.id=e.sales_manager_id
    ${c.where(...c.range("e.enquiry_date"))}
    GROUP BY u.id, u.name ORDER BY won_value DESC, received DESC`;
  return query<ManagerRow>(sql, c.p);
}

export interface BreakRow { key: string; label: string; companies: number; enq: number; sent: number; po_awaited: number; po: number }

/**
 * The current selection split four ways: by type of work, by location, by market and by sales manager.
 * Each split ignores its own filter, so you always see the alternatives next to what you picked.
 */
async function _breakdown(f: Filters) {
  const measures = `count(DISTINCT c.id)::int AS companies, count(*)::int AS enq,
       count(*) FILTER (WHERE ${JOURNEY_SQL.sent})::int AS sent,
       count(*) FILTER (WHERE ${JOURNEY_SQL.po_awaited})::int AS po_awaited,
       count(*) FILTER (WHERE ${JOURNEY_SQL.po})::int AS po`;
  const facet = async (drop: Partial<Filters>, keyExpr: string, labelExpr: string, extraJoin = "") => {
    const c = ctx({ ...f, ...drop });
    return query<BreakRow>(
      `SELECT ${keyExpr} AS key, ${labelExpr} AS label, ${measures}
       FROM enquiries e JOIN clients c ON c.id=e.client_id ${extraJoin}
       ${c.where(...c.range("e.enquiry_date"))} GROUP BY 1, 2 ORDER BY enq DESC`, c.p);
  };
  const [type, location, market, manager, total, kinds, industry] = await Promise.all([
    facet({ type: [], jw: [] }, "CASE e.enquiry_type WHEN 'jobwork' THEN 'jobwork' WHEN 'new_roll' THEN 'new_roll' ELSE 'other' END",
      "CASE e.enquiry_type WHEN 'jobwork' THEN 'Jobwork' WHEN 'new_roll' THEN 'New rolls' ELSE 'Other' END"),
    facet({ location: [] }, "COALESCE(NULLIF(c.serviced_from,''),'none')", "COALESCE(NULLIF(c.serviced_from,''),'Unit not decided yet')"),
    facet({ market: [] }, "COALESCE(NULLIF(c.market_type,''),'none')", "COALESCE(NULLIF(c.market_type,''),'Not set')"),
    facet({ manager: [] }, "COALESCE(e.sales_manager_id::text,'none')", "COALESCE(u.name,'Unassigned')", "LEFT JOIN app_users u ON u.id=e.sales_manager_id"),
    (async () => {
      const c = ctx(f);
      return query<{ companies: number; enq: number }>(`SELECT count(DISTINCT c.id)::int AS companies, count(*)::int AS enq FROM enquiries e JOIN clients c ON c.id=e.client_id ${c.where(...c.range("e.enquiry_date"))}`, c.p);
    })(),
    (async () => {
      const c = ctx({ ...f, jw: [], type: ["jobwork"] });
      return query<{ k: string; enq: number; companies: number }>(
        `SELECT k.k, count(*) FILTER (WHERE e.jobwork_types ILIKE '%'||k.k||'%')::int AS enq,
                count(DISTINCT c.id) FILTER (WHERE e.jobwork_types ILIKE '%'||k.k||'%')::int AS companies
         FROM enquiries e JOIN clients c ON c.id=e.client_id CROSS JOIN (VALUES ('Recoating'),('Grinding'),('Repair')) AS k(k)
         ${c.where(...c.range("e.enquiry_date"))} GROUP BY k.k ORDER BY k.k`, c.p);
    })(),
    facet({ industry: [] }, "COALESCE(NULLIF(c.industry,''),'none')", "COALESCE(NULLIF(c.industry,''),'Not tagged')"),
  ]);
  return { type, location, market, manager, industry, total: total[0] ?? { companies: 0, enq: 0 }, kinds };
}
export const breakdownFor = (...a: Parameters<typeof _breakdown>): ReturnType<typeof _breakdown> =>
  cached("breakdown:" + keyOf(a), 600_000, () => _breakdown(...a));

export const dashboardFor = (...a: Parameters<typeof _dashboardFor>): ReturnType<typeof _dashboardFor> =>
  cached("dashboardFor:" + keyOf(a), 900_000, () => _dashboardFor(...a));

export const managerScorecard = (...a: Parameters<typeof _managerScorecard>): ReturnType<typeof _managerScorecard> =>
  cached("managerScorecard:" + keyOf(a), 900_000, () => _managerScorecard(...a));

export const industryOptions = (...a: Parameters<typeof _industryOptions>): ReturnType<typeof _industryOptions> =>
  cached("industryOptions:" + keyOf(a), 900_000, () => _industryOptions(...a));
