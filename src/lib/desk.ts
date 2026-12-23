// The "Folders" view: plain lists of companies, enquiries, costing sheets, quotations, PIs and tax invoices, all read from the same tables the rest of the app uses.
// Nothing is copied: a folder is only a way of looking, so everything stays connected.
import { SAME_NO_SQL } from "./piSame";
import { piChangeNote, piDiff, piKey, piKeySql } from "./piVersions";
import { query } from "./db";
import { fuzzyCompanies } from "./fuzzy";
import { parseDateWords } from "./dateWords";

export interface DF { q: string; work: string; from: string; to: string; company: number | null; status: string; n: number; kind: string; mgr: string; industry: string; state: string; market: string; served: string }
type SP = Record<string, string | string[] | undefined>;
const one1 = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) ?? "";

export function parseDF(sp: SP): DF {
  const n = parseInt(one1(sp.n), 10);
  const company = parseInt(one1(sp.company), 10);
  const from0 = /^\d{4}-\d{2}-\d{2}$/.test(one1(sp.from)) ? one1(sp.from) : "", to0 = /^\d{4}-\d{2}-\d{2}$/.test(one1(sp.to)) ? one1(sp.to) : "";
  // a date typed in the search box ("7 dec", "last week", "28-11-2026") becomes the date range; the other words stay a search
  const typed = one1(sp.q).trim().slice(0, 80), dw = from0 || to0 ? null : parseDateWords(typed);
  return {
    q: dw ? dw.rest : typed,
    work: ["new", "job"].includes(one1(sp.work)) ? one1(sp.work) : "",
    from: dw ? dw.from : from0,
    to: dw ? dw.to : to0,
    company: Number.isInteger(company) ? company : null,
    status: one1(sp.status).slice(0, 20),
    n: Number.isInteger(n) && n > 0 ? Math.min(n, 1000) : 50,
    kind: ["client", "lead"].includes(one1(sp.kind)) ? one1(sp.kind) : "",
    mgr: one1(sp.mgr).slice(0, 60), industry: one1(sp.industry).slice(0, 60), state: one1(sp.state).slice(0, 60), market: ["Domestic", "Export"].includes(one1(sp.market)) ? one1(sp.market) : "",
    served: ["Ahmedabad", "Ghaziabad", "Both"].includes(one1(sp.served)) ? one1(sp.served) : "",
  };
}

/** SQL pieces that every list shares. `e` is the enquiry, `c` the company. */
export const WORK_SQL = "CASE WHEN e.enquiry_type='new_roll' THEN 'New roll' ELSE COALESCE(NULLIF(e.jobwork_types,''),'Job work') END";
export const ROLLERS_SQL = "(SELECT string_agg(DISTINCT COALESCE(NULLIF(r.roll_type,''),'Roller') || CASE WHEN r.dia IS NOT NULL AND r.fl IS NOT NULL THEN ' ' || (round(r.dia)::int)::text || 'x' || (round(r.fl)::int)::text ELSE '' END, ', ') FROM enquiry_rolls r WHERE r.enquiry_id=e.id AND (COALESCE(r.roll_type,'')<>'' OR r.dia IS NOT NULL))";

/** Each typed word must be found somewhere on the item: the company, the roller, the coating, the drawing number, the size, a quotation or PI number. */
export function wordClauses(q: string, params: unknown[], extra?: string): string[] {
  const out: string[] = [];
  for (const w0 of q.split(/\s+/).filter(Boolean).slice(0, 6)) {
    const w = /^\d{1,3}(,\d{2,3})+(\.\d+)?$/.test(w0) ? w0.replace(/,/g, "") : w0;   // an amount typed as 12,81,480 is searched as 1281480
    params.push(`%${w.replace(/[%_\\]/g, "")}%`);
    const p = `$${params.length}`;
    out.push(`(name_match(c.name, ${p}) OR e.subject ILIKE ${p} OR ${WORK_SQL} ILIKE ${p}
      OR EXISTS (SELECT 1 FROM enquiry_rolls r WHERE r.enquiry_id=e.id AND (r.roll_type ILIKE ${p} OR r.coating ILIKE ${p} OR r.our_coating ILIKE ${p} OR r.drawing_no ILIKE ${p} OR ((round(COALESCE(r.dia,0))::int)::text || 'x' || (round(COALESCE(r.fl,0))::int)::text) ILIKE ${p}))
      OR EXISTS (SELECT 1 FROM quotes q2 WHERE q2.enquiry_id=e.id AND NOT q2.is_test AND q2.quote_no ILIKE ${p})
      OR EXISTS (SELECT 1 FROM proforma_invoices p2 WHERE p2.enquiry_id=e.id AND p2.pi_no ILIKE ${p})${extra ? ` OR ${extra.replace(/\$P/g, p)}` : ""})`);
  }
  return out;
}

/** `dateCol` may name two dates joined with "|": an item is found by either (a PO by the date on it or the day it was uploaded). `extra` adds what else a word may match, `$P` standing for the word. */
export function baseWhere(f: DF, params: unknown[], dateCol: string, extra?: string): string[] {
  const w = ["e.duplicate_of IS NULL", "e.binned_at IS NULL", "NOT c.hidden"];
  if (f.company != null) { params.push(f.company); w.push(`e.client_id=$${params.length}`); }
  if (f.work === "new") w.push("e.enquiry_type='new_roll'");
  if (f.work === "job") w.push("e.enquiry_type<>'new_roll'");
  if (f.from || f.to) {
    const cols = dateCol.split("|");
    if (f.from) params.push(f.from);
    const pf = f.from ? params.length : 0;
    if (f.to) params.push(f.to);
    const pt = f.to ? params.length : 0;
    w.push("(" + cols.map((c) => "(" + [pf ? `${c} >= $${pf}::date` : "", pt ? `${c} <= $${pt}::date` : ""].filter(Boolean).join(" AND ") + ")").join(" OR ") + ")");
  }
  w.push(...wordClauses(f.q, params, extra));
  return w;
}

export const STAGE_LABEL: Record<string, string> = { enquiry: "New enquiry", quoted: "Quotation sent", revised: "Revised", po: "PO received", pi: "PI sent", invoiced: "Invoiced", paid: "Paid", lost: "Lost" };

// ---- enquiries
export interface EnqRow { id: number; d: string | null; client_id: number; company: string; work: string; rollers: string | null; stage: string; nq: number; ncost: number; npi: number; qno: string | null; fresh: boolean }
export async function deskEnquiries(f: DF): Promise<EnqRow[]> {
  const p: unknown[] = []; const w = baseWhere(f, p, "e.enquiry_date");
  p.push(f.n + 1);
  return query<EnqRow>(
    `SELECT e.id, e.enquiry_date::text AS d, e.client_id, c.name || COALESCE(' / ' || NULLIF(c.aka,''), '') AS company, ${WORK_SQL} AS work, ${ROLLERS_SQL} AS rollers, e.stage,
            (SELECT count(*)::int FROM quotes q WHERE q.enquiry_id=e.id AND NOT q.is_test) AS nq,
            (SELECT count(*)::int FROM enquiry_costings k WHERE k.enquiry_id=e.id) AS ncost,
            (SELECT count(DISTINCT ${piKeySql("pi")})::int FROM proforma_invoices pi WHERE pi.enquiry_id=e.id) AS npi,
            (SELECT quote_no FROM quotes q WHERE q.enquiry_id=e.id AND NOT q.is_test ORDER BY revision DESC, id DESC LIMIT 1) AS qno,
            (e.created_at > now() - interval '2 days') AS fresh
     FROM enquiries e JOIN clients c ON c.id=e.client_id
     WHERE ${w.join(" AND ")}
     ORDER BY CASE WHEN e.created_at > now() - interval '2 days' THEN e.created_at ELSE e.enquiry_date::timestamptz END DESC NULLS LAST, e.id DESC LIMIT $${p.length}`, p);
}

// ---- costing sheets
export interface CostRow { id: number; enquiry_id: number; roll_id: number | null; kind: string; status: string; approved_by: string | null; total: number | null; u: string; company: string; roller: string | null; size: string | null; work: string }
export async function deskCostings(f: DF): Promise<CostRow[]> {
  const p: unknown[] = []; const w = baseWhere(f, p, "k.updated_at");
  if (f.status === "approved") w.push("k.status='approved'");
  if (f.status === "draft") w.push("k.status<>'approved'");
  p.push(f.n + 1);
  return query<CostRow>(
    `SELECT k.id, k.enquiry_id, k.roll_id, k.kind, k.status, k.approved_by, k.total::float8 AS total, k.updated_at::text AS u, c.name || COALESCE(' / ' || NULLIF(c.aka,''), '') AS company, r.roll_type AS roller,
            CASE WHEN r.dia IS NOT NULL AND r.fl IS NOT NULL THEN (round(r.dia)::int)::text || ' x ' || (round(r.fl)::int)::text END AS size, ${WORK_SQL} AS work
     FROM enquiry_costings k JOIN enquiries e ON e.id=k.enquiry_id JOIN clients c ON c.id=e.client_id LEFT JOIN enquiry_rolls r ON r.id=k.roll_id
     WHERE ${w.join(" AND ")} ORDER BY k.updated_at DESC, k.id DESC LIMIT $${p.length}`, p);
}

// ---- quotations (a quotation and its revisions are one entry)
export interface QRow { made_from: string | null; id: number; enquiry_id: number; quote_no: string; revision: number; status: string; d: string | null; value: number | null; sent_at: string | null; company: string; client_id: number; work: string; rollers: string | null }
export interface QGroup { top: QRow; older: QRow[] }
export async function deskQuotations(f: DF): Promise<QGroup[]> {
  const p: unknown[] = []; const w = baseWhere(f, p, "q.quote_date");
  w.push("NOT q.is_test");
  if (f.status === "draft") w.push("q.status IN ('draft','with_manager','approved')");
  if (f.status === "sent") w.push("q.status='sent'");
  p.push(f.n * 4 + 20);
  const rows = await query<QRow>(
    `SELECT q.id, q.enquiry_id, q.quote_no, q.revision, q.status, q.made_from, q.quote_date::text AS d, q.subtotal::float8 AS value, q.sent_at::text AS sent_at, c.name || COALESCE(' / ' || NULLIF(c.aka,''), '') AS company, e.client_id, ${WORK_SQL} AS work, ${ROLLERS_SQL} AS rollers
     FROM quotes q JOIN enquiries e ON e.id=q.enquiry_id JOIN clients c ON c.id=e.client_id
     WHERE ${w.join(" AND ")} ORDER BY COALESCE(q.sent_at, q.created_at) DESC, q.id DESC LIMIT $${p.length}`, p);
  const groups = new Map<string, QRow[]>();
  for (const r of rows) {
    const key = `${r.enquiry_id}|${r.quote_no.replace(/\s*\(outside app.*$/i, "")}`;
    (groups.get(key) ?? groups.set(key, []).get(key)!).push(r);
  }
  const all = [...groups.values()].map((g) => { const s = [...g].sort((a, b) => b.revision - a.revision || b.id - a.id); return { top: s[0], older: s.slice(1) }; });
  // "revised": only the quotations that have been revised
  return (f.status === "revised" ? all.filter((g) => g.top.revision > 0 || g.older.length > 0) : all).slice(0, f.n + 1);
}

// ---- proforma invoices
export interface PiRow { id: number; enquiry_id: number; pi_no: string | null; d: string | null; amount: number | null; currency: string | null; sent_on: string | null; adv: number | null; rev: number | null; why: string | null; company: string; client_id: number; work: string; rollers: string | null; nq: number; same_no: string | null;
  /** the lines of the PI (description, quantity, rate for one), what the PI printed as its details, and its GST percent: the roller, work, quantity, rate and amounts in the list */
  pl: { d: string | null; q: number | null; p: number | null }[] | null; dj: string | null; gst: number | null }
/** A PI and its revisions are one entry: the latest on top, the earlier versions inside, and what changed in the latest. */
export interface PiGroup { top: PiRow; older: PiRow[]; note: string | null }
export async function deskPis(f: DF): Promise<PiGroup[]> {
  const p: unknown[] = []; const w = baseWhere(f, p, "p.pi_date", "p.pi_no ILIKE $P OR p.po_ref ILIKE $P OR p.bill_to_name ILIKE $P OR p.attn ILIKE $P OR p.amount::bigint::text ILIKE $P OR c.aka ILIKE $P");
  p.push(f.n * 4 + 20);
  const select = `SELECT p.id, p.enquiry_id, p.pi_no, p.pi_date::text AS d, p.amount::float8 AS amount, p.currency, p.sent_on::text AS sent_on, p.advance_received::float8 AS adv, p.revision AS rev, p.revision_note AS why, c.name || COALESCE(' / ' || NULLIF(c.aka,''), '') AS company, e.client_id, ${WORK_SQL} AS work, ${ROLLERS_SQL} AS rollers,
            (SELECT count(*)::int FROM quotes q WHERE q.enquiry_id=e.id AND NOT q.is_test) AS nq, ${SAME_NO_SQL} AS same_no,
            (SELECT json_agg(json_build_object('d', l.description, 'q', l.qty, 'p', l.rate) ORDER BY l.line_no, l.id) FROM pi_lines l WHERE l.pi_id=p.id) AS pl, p.details_json AS dj, p.gst_pct::float8 AS gst
     FROM proforma_invoices p JOIN enquiries e ON e.id=p.enquiry_id JOIN clients c ON c.id=e.client_id`;
  const hits = await query<PiRow>(`${select} WHERE ${w.join(" AND ")} ORDER BY p.pi_date DESC NULLS LAST, p.id DESC LIMIT $${p.length}`, p);
  const keys = [...new Set(hits.map(piKey))].slice(0, f.n + 1);
  if (!keys.length) return [];
  // every version of the PIs found, also one that the search words or the dates left out
  const all = await query<PiRow>(`${select} WHERE p.enquiry_id = ANY($1::int[])`, [[...new Set(hits.map((h) => h.enquiry_id))]]);
  return Promise.all(keys.map(async (k) => {
    const [top, ...older] = all.filter((r) => piKey(r) === k).sort((a, b) => (b.rev ?? 0) - (a.rev ?? 0) || b.id - a.id);
    const typed = top.why?.trim() && !top.why.includes("|") ? top.why.trim() : "";
    const note = older.length ? [typed, piChangeNote(await piDiff(older[0].id, top.id))].filter(Boolean).join(" · ") : null;
    return { top, older, note };
  }));
}

// ---- tax invoices (TI)
export interface TiRow { id: number; enquiry_id: number; invoice_no: string | null; d: string | null; amount: number | null; settled: boolean | null; company: string; client_id: number; work: string; rollers: string | null }
export async function deskInvoices(f: DF): Promise<TiRow[]> {
  const p: unknown[] = []; const w = baseWhere(f, p, "i.invoice_date");
  const extraIn = "";
  void extraIn;
  p.push(f.n + 1);
  return query<TiRow>(
    `SELECT i.id, i.enquiry_id, i.invoice_no, i.invoice_date::text AS d, i.amount::float8 AS amount, i.settled, c.name || COALESCE(' / ' || NULLIF(c.aka,''), '') AS company, e.client_id, ${WORK_SQL} AS work, ${ROLLERS_SQL} AS rollers
     FROM invoices i JOIN enquiries e ON e.id=i.enquiry_id JOIN clients c ON c.id=e.client_id
     WHERE ${w.join(" AND ")} ORDER BY i.invoice_date DESC NULLS LAST, i.id DESC LIMIT $${p.length}`, p);
}

// ---- companies
export interface CoRow { id: number; name: string; city: string | null; state: string | null; client: boolean; industry: string | null; market: string | null; manager: string | null; served: string | null; last_d: string | null; n_active: number; n_disp: number; n_enq: number; n_ok: number }
export async function deskCompanies(f: DF, orders = ""): Promise<CoRow[]> {
  const p: unknown[] = []; const w = ["NOT c.hidden", "NOT c.not_a_company"];
  if (f.q) {
    // the smart match (typos, initials, aliases, contact people, GST) widens the plain word match
    const ids = (await fuzzyCompanies(f.q, 60)).map((h) => h.id);
    const ws: string[] = [];
    for (const word of f.q.split(/\s+/).filter(Boolean).slice(0, 5)) { p.push(`%${word.replace(/[%_\\]/g, "")}%`); ws.push(`(name_match(c.name, $${p.length}) OR c.city ILIKE $${p.length})`); }
    p.push(ids);
    w.push(`((${ws.join(" AND ") || "false"}) OR c.id = ANY($${p.length}::int[]))`);
  }
  const outer: string[] = [];
  if (f.kind === "client") outer.push("b.client"); else if (f.kind === "lead") outer.push("NOT b.client");
  if (f.mgr) { p.push(f.mgr); outer.push(`b.manager = $${p.length}`); }
  if (f.industry) { p.push(f.industry); outer.push(`b.industry = $${p.length}`); }
  if (f.state) { p.push(f.state); outer.push(`b.state = $${p.length}`); }
  if (f.market) { p.push(f.market); outer.push(`b.market = $${p.length}`); }
  if (f.served === "Both") outer.push("b.served LIKE '%+%'"); else if (f.served) { p.push(`%${f.served}%`); outer.push(`b.served ILIKE $${p.length}`); }
  const mine = "FROM purchase_orders o JOIN enquiries e ON e.id=o.enquiry_id WHERE e.client_id=b.id AND e.duplicate_of IS NULL AND e.binned_at IS NULL";
  const live = "FROM enquiries e WHERE e.client_id=b.id AND e.duplicate_of IS NULL AND e.binned_at IS NULL";
  if (orders === "active" || orders === "dispatched") outer.push(`EXISTS (SELECT 1 ${mine} AND o.order_status='${orders}')`);
  else if (orders === "any" || orders === "unchecked") outer.push(`EXISTS (SELECT 1 ${mine} AND o.order_status IN ('active','dispatched'))`);
  if (orders === "unchecked") outer.push(`EXISTS (SELECT 1 ${live} AND e.reviewed_at IS NULL)`);
  p.push(f.n + 1);
  return query<CoRow>(
    `WITH base AS (SELECT c.id, c.name, c.city, c.state, COALESCE(c.in_tally,false) AS client, c.industry, c.market_type AS market,
                         (SELECT max(e.enquiry_date)::text FROM enquiries e WHERE e.client_id=c.id AND e.duplicate_of IS NULL) AS last_d,
                         COALESCE((SELECT u.name FROM app_users u WHERE u.id=c.sales_manager_id),
                                  (SELECT u.name FROM enquiries e JOIN app_users u ON u.id=e.sales_manager_id WHERE e.client_id=c.id AND e.duplicate_of IS NULL AND e.sales_manager_id IS NOT NULL ORDER BY e.enquiry_date DESC NULLS LAST, e.id DESC LIMIT 1)) AS manager
                  FROM clients c WHERE ${w.join(" AND ")}),
         base2 AS (SELECT b.*, COALESCE((SELECT string_agg(DISTINCT u.n, ' + ' ORDER BY u.n) FROM (SELECT CASE i.unit_id WHEN 1 THEN 'Ahmedabad' WHEN 2 THEN 'Ghaziabad' END AS n FROM invoices i JOIN enquiries e ON e.id=i.enquiry_id WHERE e.client_id=b.id AND e.duplicate_of IS NULL AND i.unit_id IN (1,2)) u), (SELECT sf.serviced_from FROM clients sf WHERE sf.id=b.id)) AS served FROM base b)
     SELECT b.*,
            (SELECT count(*)::int ${mine} AND o.order_status='active') AS n_active,
            (SELECT count(*)::int ${mine} AND o.order_status='dispatched') AS n_disp,
            (SELECT count(*)::int ${live}) AS n_enq,
            (SELECT count(*)::int ${live} AND e.reviewed_at IS NOT NULL) AS n_ok
     FROM base2 b ${outer.length ? "WHERE " + outer.join(" AND ") : ""} ORDER BY b.last_d DESC NULLS LAST, b.name LIMIT $${p.length}`, p);
}

/** What each header filter of the Companies table offers: only values that really exist. */
export async function deskCompanyOptions() {
  const ok = "NOT c.hidden AND NOT c.not_a_company";
  const [industry, state, mgr] = await Promise.all([
    query<{ v: string }>(`SELECT DISTINCT c.industry AS v FROM clients c WHERE ${ok} AND c.industry IS NOT NULL AND c.industry<>'' ORDER BY 1`),
    query<{ v: string }>(`SELECT DISTINCT c.state AS v FROM clients c WHERE ${ok} AND c.state IS NOT NULL AND c.state<>'' ORDER BY 1`),
    query<{ v: string }>(`SELECT DISTINCT u.name AS v FROM app_users u WHERE u.role IN ('sales','admin') ORDER BY 1`),
  ]);
  return { industry: industry.map((x) => x.v), state: state.map((x) => x.v), mgr: mgr.map((x) => x.v), market: ["Domestic", "Export"] };
}

export async function companyCounts(id: number) {
  const r = await query<{ name: string; city: string | null; state: string | null; ne: number; nc: number; nq: number; npi: number; nti: number }>(
    `SELECT c.name, c.city, c.state,
       (SELECT count(*)::int FROM enquiries e WHERE e.client_id=c.id AND e.duplicate_of IS NULL AND e.binned_at IS NULL) AS ne,
       (SELECT count(*)::int FROM enquiry_costings k JOIN enquiries e ON e.id=k.enquiry_id WHERE e.client_id=c.id AND e.duplicate_of IS NULL) AS nc,
       (SELECT count(*)::int FROM quotes q JOIN enquiries e ON e.id=q.enquiry_id WHERE e.client_id=c.id AND e.duplicate_of IS NULL AND NOT q.is_test) AS nq,
       (SELECT count(DISTINCT ${piKeySql("p")})::int FROM proforma_invoices p JOIN enquiries e ON e.id=p.enquiry_id WHERE e.client_id=c.id AND e.duplicate_of IS NULL) AS npi,
       (SELECT count(*)::int FROM invoices i JOIN enquiries e ON e.id=i.enquiry_id WHERE e.client_id=c.id AND e.duplicate_of IS NULL) AS nti
     FROM clients c WHERE c.id=$1`, [id]);
  return r[0] ?? null;
}
