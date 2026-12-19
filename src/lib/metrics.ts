// One query gives every company its own numbers; the dashboard metrics and the drill-down lists are all derived from it,
// so what a tile says and what the list under it shows can never disagree.
import { query } from "./db";
import { cached, keyOf } from "./cache";
import { LEAD_BUCKET_SQL } from "./journey";

export interface Co {
  id: number; name: string; in_tally: boolean; industry: string | null; loc: string | null; mkt: string | null; bucket: string; managers: string | null;
  enq: number; open_enq: number; to_quote: number; quoted_open: number; stalled: number; lost_n: number;
  won_n: number; last_order: string | null; first_order: string | null; first_enq: string | null; last_enq: string | null;
  orders_12m: number; value_12m: number; value_all: number; open_value: number; oldest_unquoted: string | null;
}

export interface MetricFilters {
  mode: "in" | "out" | "all"; location: string[]; market: string[]; industry: string[]; type: string[]; jw: string[]; manager: string[];
  bucket: string[]; client: string[];
}

async function _companies(f: MetricFilters): Promise<Co[]> {
  const p: unknown[] = [];
  const add = (v: unknown) => { p.push(v); return `$${p.length}`; };
  const cw: string[] = ["NOT c.hidden", "NOT c.not_a_company"];
  if (f.mode === "in") cw.push("c.in_tally");
  if (f.mode === "out") cw.push("NOT c.in_tally");
  if (f.location.length && f.mode !== "out") cw.push(`(c.serviced_from = ANY(${add(f.location)}::text[]) AND c.in_tally)`);
  if (f.market.length) cw.push(`c.market_type = ANY(${add(f.market)}::text[])`);
  if (f.industry.length) cw.push(`c.industry = ANY(${add(f.industry)}::text[])`);
  if (f.client.length) cw.push(`c.id = ANY(${add(f.client.map((x) => parseInt(x, 10)))}::int[])`);
  if (f.bucket.length && f.mode !== "in") cw.push(`(NOT c.in_tally AND ${LEAD_BUCKET_SQL} = ANY(${add(f.bucket)}::text[]))`);
  const ew: string[] = ["e.duplicate_of IS NULL"];
  if (f.type.length) ew.push(`e.enquiry_type = ANY(${add(f.type)}::text[])`);
  if (f.jw.length) ew.push(`e.jobwork_types ILIKE ANY(${add(f.jw.map((x) => `%${x}%`))}::text[])`);
  if (f.manager.length) ew.push(`e.sales_manager_id = ANY(${add(f.manager.map((x) => parseInt(x, 10)))}::int[])`);
  return query<Co>(
    `SELECT c.id, c.name, c.in_tally, c.industry, c.serviced_from AS loc, c.market_type AS mkt, ${LEAD_BUCKET_SQL} AS bucket,
            x.managers, COALESCE(x.enq,0) AS enq, COALESCE(x.open_enq,0) AS open_enq, COALESCE(x.to_quote,0) AS to_quote,
            COALESCE(x.quoted_open,0) AS quoted_open, COALESCE(x.stalled,0) AS stalled, COALESCE(x.lost_n,0) AS lost_n,
            COALESCE(x.won_n,0) AS won_n, x.last_order::text, x.first_order::text, x.first_enq::text, x.last_enq::text,
            COALESCE(x.orders_12m,0) AS orders_12m, COALESCE(x.value_12m,0)::float8 AS value_12m, COALESCE(x.value_all,0)::float8 AS value_all,
            COALESCE(x.open_value,0)::float8 AS open_value, x.oldest_unquoted::text
     FROM clients c
     LEFT JOIN LATERAL (
       SELECT string_agg(DISTINCT u.name, ', ') AS managers,
              count(*)::int AS enq,
              count(*) FILTER (WHERE e.status='open')::int AS open_enq,
              count(*) FILTER (WHERE e.status='open' AND NOT EXISTS (SELECT 1 FROM quotes q WHERE q.enquiry_id=e.id))::int AS to_quote,
              count(*) FILTER (WHERE e.status='open' AND e.stage IN ('quoted','revised'))::int AS quoted_open,
              count(*) FILTER (WHERE e.status='open' AND e.stage IN ('quoted','revised')
                                 AND (e.next_followup IS NULL OR e.next_followup < current_date)
                                 AND e.enquiry_date < current_date - 14)::int AS stalled,
              count(*) FILTER (WHERE e.status='lost')::int AS lost_n,
              count(*) FILTER (WHERE e.status='won')::int AS won_n,
              max(e.od) FILTER (WHERE e.status='won') AS last_order,
              min(e.od) FILTER (WHERE e.status='won') AS first_order,
              min(e.enquiry_date) AS first_enq, max(e.enquiry_date) AS last_enq,
              count(*) FILTER (WHERE e.status='won' AND e.od >= current_date - 365)::int AS orders_12m,
              sum(e.ov) FILTER (WHERE e.status='won' AND e.od >= current_date - 365) AS value_12m,
              sum(e.ov) FILTER (WHERE e.status='won') AS value_all,
              sum(e.qv) FILTER (WHERE e.status='open' AND e.stage IN ('quoted','revised')) AS open_value,
              min(e.enquiry_date) FILTER (WHERE e.status='open' AND NOT EXISTS (SELECT 1 FROM quotes q WHERE q.enquiry_id=e.id)) AS oldest_unquoted
       FROM (
         SELECT e.*, COALESCE((SELECT min(po.po_date) FROM purchase_orders po WHERE po.enquiry_id=e.id), e.enquiry_date) AS od,
                COALESCE((SELECT sum(po.value) FROM purchase_orders po WHERE po.enquiry_id=e.id), 0) AS ov,
                (SELECT sum(l.qty*l.unit_price) FROM quote_lines l JOIN quotes q ON q.id=l.quote_id
                  WHERE q.enquiry_id=e.id AND q.revision=(SELECT max(revision) FROM quotes WHERE enquiry_id=e.id)) AS qv
         FROM enquiries e WHERE e.client_id=c.id AND ${ew.join(" AND ")}
       ) e LEFT JOIN app_users u ON u.id=e.sales_manager_id
     ) x ON true
     WHERE ${cw.join(" AND ")}`, p);
}
export const companies = (f: MetricFilters) => cached("companies:" + keyOf([f]), 300_000, () => _companies(f));

/** Health of a billed customer, from how recently and how regularly they order. */
export type Health = "regular" | "active" | "slipping" | "silent" | "never";
export const HEALTH_LABEL: Record<Health, string> = {
  regular: "Regular", active: "Active", slipping: "Slipping", silent: "Silent", never: "No order on file",
};
export const HEALTH_HELP: Record<Health, string> = {
  regular: "3+ orders in 12 months, last within 3 months",
  active: "ordered in the last 6 months",
  slipping: "last order 6–12 months ago",
  silent: "ordered before, nothing for 12+ months",
  never: "billed in Tally, but no PO in the app yet — fills in after Tally sync",
};
export function healthOf(c: Co, today = new Date()): Health {
  if (c.won_n === 0 || !c.last_order) return "never";
  const days = (today.getTime() - new Date(c.last_order).getTime()) / 86_400_000;
  if (c.orders_12m >= 3 && days <= 92) return "regular";
  if (days <= 183) return "active";
  if (days <= 365) return "slipping";
  return "silent";
}
export const daysSince = (d: string | null, today = new Date()) => (d ? Math.floor((today.getTime() - new Date(d).getTime()) / 86_400_000) : null);
