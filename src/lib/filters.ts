import { resolvePeriod } from "./period";
import type { Filters } from "./dashboardData";

type SP = Record<string, string | string[] | undefined>;
const first = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) || undefined;
const many = (v: string | string[] | undefined) => (v === undefined ? [] : Array.isArray(v) ? v : [v]).filter(Boolean);

/** Reads the shared filter query string (period + location/market/industry/tally/type/jobwork/manager). */
export function parseFilters(sp: SP) {
  const period = resolvePeriod(first(sp.period), new Date(), { from: first(sp.pf), to: first(sp.pt) });
  const f: Filters = {
    from: period.from, to: period.to,
    location: many(sp.location), market: many(sp.market), industry: many(sp.industry),
    ctype: many(sp.ctype), type: many(sp.type), manager: many(sp.manager), jw: many(sp.jw), client: many(sp.client), rq: first(sp.rq) ?? undefined, tally: many(sp.tally).length ? many(sp.tally) : ["in"], // default view: clients
  };
  return { period, f };
}

/** Query string carrying the same filters, for links that open the matching records. */
export function filterQuery(period: { from: string | null; to: string | null }, f: Filters, skip: (keyof Filters)[] = []) {
  const q = new URLSearchParams();
  if (period.from) q.set("from", period.from);
  if (period.to) q.set("to", period.to);
  for (const k of ["location", "market", "industry", "ctype", "type", "manager", "jw", "client", "tally"] as const) {
    if (skip.includes(k)) continue;
    for (const v of f[k] ?? []) q.append(k, v);
  }
  return q;
}
