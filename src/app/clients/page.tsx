import Link from "@/components/NoPrefetchLink";
import AddContact from "@/components/AddContact";
import CompanyManagerSelect from "@/components/CompanyManagerSelect";
import ContactUpload from "@/components/ContactUpload";
import LiveSearch from "@/components/LiveSearch";
import { query } from "@/lib/db";
import { cached, keyOf } from "@/lib/cache";
import { clientActiveSql, activeCond, dormantCond } from "@/lib/activity";
import { PageHead, inputCls, btnCls, btnGhost } from "@/components/ui";
import { clientStats, listSalesManagers } from "@/lib/data";
import { JOURNEY_SQL, LEAD_BUCKET_SQL } from "@/lib/journey";
import { resolvePeriod } from "@/lib/period";
import { setLeadBucket } from "@/lib/leadActions";
import { INDUSTRIES } from "@/lib/industry";
import FilterMenu, { type MenuOpt } from "@/components/FilterMenu";
import PeriodSelect from "@/components/PeriodSelect";
import AutoCloseMenus from "@/components/AutoCloseMenus";
import { enquiryRows, passes, stateOf, type JState, type RowFilter } from "@/lib/rows";

type SP = Promise<Record<string, string | string[] | undefined>>;
const first = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) || undefined;
const many = (v: string | string[] | undefined) => (v === undefined ? [] : Array.isArray(v) ? v : [v]).filter(Boolean);

const LEADS = [
  { key: "active", label: "Active leads" },
  { key: "dormant", label: "Dormant (old, parked)" },
  { key: "lost", label: "Lost" },
  { key: "all", label: "All leads" },
  { key: "ordered", label: "Already ordered" },
  { key: "never", label: "Never ordered" },
  { key: "match", label: "Maybe in Tally" },
  { key: "check", label: "Name to fix" },
] as const;
const PERIODS = [
  { key: "d7", label: "7 days" }, { key: "d15", label: "15 days" }, { key: "d30", label: "30 days" },
  { key: "fy0", label: "This FY" }, { key: "all", label: "All time" },
];

interface Row {
  id: number; name: string; loc: string | null; mkt: string | null; ind: string | null; in_tally: boolean; managers: string | null; best: string | null; last: string | null; bucket: string;
  active: boolean; mk: number; inf: number; enq: number; to_quote: number; pending_send: number; with_manager: number; po_awaited: number; po: number; won: number;
}

export default async function Clients({ searchParams }: { searchParams: SP }) {
  const sp = await searchParams;
  const q = first(sp.q);
  const mode: "in" | "out" | "all" = first(sp.tally) === "out" ? "out" : first(sp.tally) === "in" ? "in" : "all"; // everything by default: existing clients first, then leads
  const lead = mode === "out" ? first(sp.lead) ?? "active" : ""; // leads open on the active ones; old ones are parked as dormant
  const location = mode === "out" ? [] : many(sp.location);
  const market = many(sp.market);
  const manager = many(sp.manager);
  const act = first(sp.act) === "active" || first(sp.act) === "dormant" ? first(sp.act)! : "";
  const industry = many(sp.industry);
  const lim = Math.min(Math.max(parseInt(first(sp.n) ?? "", 10) || 100, 100), 1200); // companies loaded now: 100 at a time keeps the page quick
  const periodKey = first(sp.period) ?? "all";
  const STATES: { k: JState; label: string }[] = [{ k: "toquote", label: "Quotation due" }, { k: "withmgr", label: "With manager" }, { k: "quoted", label: "Quotation sent" }, { k: "po", label: "PO received" }, { k: "lost", label: "Lost" }, { k: "dormant", label: "Dormant" }];
  const stPick = STATES.find((x) => x.k === first(sp.st))?.k ?? "";
  const months = (first(sp.months) ?? "").split(",").filter((x) => /^\d{4}-\d{2}$/.test(x));
  const period = resolvePeriod(months.length ? "ms" : periodKey, new Date(), { from: first(sp.pf), to: first(sp.pt), months });
  const from = period.from ?? null, to = period.to ?? null;

  const managers = await listSalesManagers();
  const states = mode === "in" ? ["tally"] : mode === "out" ? (lead === "match" || lead === "check" ? [lead] : ["out"]) : [];
  const st = await clientStats({ withEnquiry: true });
  const stF = await clientStats({ location, market, states, from, to, withEnquiry: true });

  // the status pick (a link from elsewhere) needs the enquiry rows; the page itself no longer shows a metrics table
  const rfBase: RowFilter = { mode: "all", location, market, industry, type: [], jw: [], manager, bucket: [], client: [], age: [], source: [], asg: [] };
  const pool = stPick ? await (async () => { const [rawRows, wmRows] = await Promise.all([enquiryRows(from, to), enquiryRows(null, null, "withmgr")]); const have = new Set(rawRows.map((r) => r.id)); return [...rawRows, ...wmRows.filter((r) => !have.has(r.id))]; })() : [];
  // ---- which companies
  const buildWhere = (skip: string) => {
  const where: string[] = ["NOT c.hidden"];
  const params: unknown[] = [];
  const add = (v: unknown) => { params.push(v); return `$${params.length}`; };
  if (q) { const qq = add(`%${q}%`); where.push(`(name_match(c.name, ${qq}) OR EXISTS (SELECT 1 FROM client_aliases ca WHERE ca.client_id=c.id AND name_match(ca.alias, ${qq})))`); }
  if (market.length) where.push(`c.market_type = ANY(${add(market)}::text[])`);
  if (industry.length && skip !== "industry") where.push(`c.industry = ANY(${add(industry)}::text[])`);
  if (location.length) where.push(`(c.serviced_from = ANY(${add(location)}::text[]) AND c.in_tally)`);
  if (mode === "in") where.push("c.in_tally");
  if (mode === "out") where.push("NOT c.in_tally");
  if (lead === "check") where.push("c.not_a_company");
  else where.push("NOT c.not_a_company");
  if (lead === "active" || lead === "dormant" || lead === "lost") where.push(`${LEAD_BUCKET_SQL} = '${lead}'`);
  if (lead === "match") where.push("c.id IN (SELECT candidate_client_id FROM tally_suggestions WHERE status='pending')");
  if (lead === "ordered" || lead === "never")
    where.push(`${lead === "never" ? "NOT " : ""}EXISTS (SELECT 1 FROM enquiries e WHERE e.client_id=c.id AND (e.status='won' OR EXISTS (SELECT 1 FROM purchase_orders p WHERE p.enquiry_id=e.id)))`);

  if (act && skip !== "act") where.push(act === "active" ? activeCond("c") : dormantCond("c"));
  // enquiry-level conditions that the metrics and the "has activity" test share (period, sales manager)
  const eCond: string[] = ["e.duplicate_of IS NULL"];
  if (from) eCond.push(`e.enquiry_date >= ${add(from)}::date`);
  if (to) eCond.push(`e.enquiry_date <= ${add(to)}::date`);
  if (manager.length && skip !== "manager") { const ids = manager.filter((x) => x !== "none").map((x) => parseInt(x, 10)); const parts = [ids.length ? `e.sales_manager_id = ANY(${add(ids)}::int[])` : null, manager.includes("none") ? "e.sales_manager_id IS NULL" : null].filter(Boolean); eCond.push(`(${parts.join(" OR ")})`); }
  const E = eCond.length ? " AND " + eCond.join(" AND ") : "";
  where.push(`EXISTS (SELECT 1 FROM enquiries e WHERE e.client_id=c.id${E})`); // only companies that have at least one enquiry or invoice: the same basis as the numbers in the table at the top
  return { where, params, E, eCond };
  };
  const { where, params, E } = buildWhere("");
  if (stPick) {
    const ids = new Set<number>();
    for (const r of pool) if (passes(r, { ...rfBase, mode }) && stateOf(r) === stPick) ids.add(r.client_id);
    where.push(`c.id = ANY(${(params.push([...ids]), `$${params.length}`)}::int[])`);
  }
  // how many companies each industry / sales manager would show, with every other choice kept
  const iw = buildWhere("industry"), mw = buildWhere("manager");
  const [indRows, mgrRows] = await Promise.all([
    query<{ k: string | null; n: number }>(`SELECT c.industry AS k, count(*)::int AS n FROM clients c WHERE ${iw.where.join(" AND ")} GROUP BY 1`, iw.params),
    query<{ k: number | null; n: number }>(`SELECT e.sales_manager_id AS k, count(DISTINCT c.id)::int AS n FROM clients c JOIN enquiries e ON e.client_id=c.id${mw.E} WHERE ${mw.where.join(" AND ")} GROUP BY 1`, mw.params),
  ]);
  const aw = buildWhere("act");
  const actN = (await cached("clientsdir-act:" + keyOf([q, mode, lead, location, market, manager, industry, from, to, stPick]), 600_000, () => query<{ a: number; d: number }>(`SELECT count(*) FILTER (WHERE ${activeCond("c")})::int AS a, count(*) FILTER (WHERE ${dormantCond("c")})::int AS d FROM clients c WHERE ${aw.where.join(" AND ")}`, aw.params)))[0] ?? { a: 0, d: 0 };
  const indN = new Map(indRows.map((r) => [r.k ?? "", r.n])), mgrN = new Map(mgrRows.map((r) => [r.k, r.n]));

  const cnt = (cond: string) => `(SELECT count(*)::int FROM enquiries e WHERE e.client_id=c.id${E}${cond ? " AND " + cond : ""})`;
  const key = keyOf([q, mode, lead, location, market, manager, industry, from, to, stPick, lim, act]);
  const rows = await cached("clientsdir:" + key, 600_000, () => query<Row>(
    `SELECT c.id, c.name, c.serviced_from AS loc, c.market_type AS mkt, c.industry AS ind, c.in_tally, ${LEAD_BUCKET_SQL} AS bucket,
            ${clientActiveSql("c")} AS active,
            (SELECT string_agg(DISTINCT u.name, ', ') FROM enquiries e JOIN app_users u ON u.id=e.sales_manager_id WHERE e.client_id=c.id${E}) AS managers,
            (SELECT t.name FROM tally_suggestions s JOIN clients t ON t.id=s.tally_client_id WHERE s.candidate_client_id=c.id AND s.status='pending' ORDER BY s.score DESC LIMIT 1) AS best,
            (SELECT max(e.enquiry_date)::text FROM enquiries e WHERE e.client_id=c.id${E}) AS last,
            (SELECT count(*) FILTER (WHERE COALESCE(m.mailbox,'marketing')<>'info')::int FROM emails m WHERE m.client_id=c.id) AS mk,
            (SELECT count(*) FILTER (WHERE m.mailbox='info')::int FROM emails m WHERE m.client_id=c.id) AS inf,
            ${cnt("")} AS enq,
            ${cnt(JOURNEY_SQL.to_quote)} AS to_quote,
            ${cnt(JOURNEY_SQL.pending_send)} AS pending_send,
            ${cnt(JOURNEY_SQL.with_manager)} AS with_manager,
            ${cnt(JOURNEY_SQL.po_awaited)} AS po_awaited,
            ${cnt(JOURNEY_SQL.po)} AS po,
            COALESCE((SELECT sum(po.value) FROM purchase_orders po JOIN enquiries e ON e.id=po.enquiry_id WHERE e.client_id=c.id${E}),0)::float8 AS won
     FROM clients c WHERE ${where.join(" AND ")} ORDER BY (CASE WHEN c.in_tally THEN 0 ELSE 1 END), (CASE WHEN ${clientActiveSql("c")} THEN 0 ELSE 1 END), lower(c.name) LIMIT ${lim}`, params)); // existing clients first, then leads; within each the active ones, then the dormant; each A to Z

  const totalN = (await cached("clientsdir-n:" + key, 600_000, () => query<{ n: number }>(`SELECT count(*)::int AS n FROM clients c WHERE ${where.join(" AND ")}`, params)))[0]?.n ?? rows.length;
  const bucketRows = mode === "out"
    ? await cached("leadbuckets", 600_000, () => query<{ b: string; n: number }>(
        `SELECT ${LEAD_BUCKET_SQL} AS b, count(*)::int AS n FROM clients c WHERE NOT c.hidden AND NOT c.in_tally AND NOT c.not_a_company GROUP BY 1`))
    : [];
  const bucketN = (k: string) => (k === "all" ? bucketRows.reduce((a, r) => a + r.n, 0) : bucketRows.find((r) => r.b === k)?.n);
  const backHref = `/clients?${new URLSearchParams({ tally: mode, lead, period: periodKey }).toString()}`;

  // ---- buttons: each one toggles a single filter and keeps the rest
  const contactRows = rows.length
    ? await query<{ client_id: number; name: string | null; designation: string | null; email: string | null; phone: string | null; email2: string | null; phone2: string | null }>(
        "SELECT client_id, name, designation, email, phone, email2, phone2 FROM contacts WHERE client_id = ANY($1::int[]) AND COALESCE(email,'') !~* '(credflow|ashokaroll|amdllp|mailer-daemon|noreply|no-reply)' ORDER BY is_primary DESC, (name IS NULL), name", [rows.map((r) => r.id)])
    : [];
  const contactsBy = new Map<number, typeof contactRows>();
  for (const c of contactRows) contactsBy.set(c.client_id, [...(contactsBy.get(c.client_id) ?? []), c]);
  // the sales manager(s) of each shown company, and what each of its enquiries has now
  const shownIds = rows.map((r) => r.id);
  const ck = keyOf(shownIds);
  const cmRows = shownIds.length ? await cached("cdir-cm:" + ck, 600_000, () => query<{ id: number; cm: number | null; sm: number | null }>("SELECT id, sales_manager_id AS cm, second_manager_id AS sm FROM clients WHERE id = ANY($1::int[])", [shownIds])) : [];
  const mixRows = shownIds.length ? await cached("cdir-mix:" + ck, 600_000, () => query<{ client_id: number; mid: number | null; n: number }>("SELECT client_id, sales_manager_id AS mid, count(*)::int AS n FROM enquiries WHERE client_id = ANY($1::int[]) AND duplicate_of IS NULL GROUP BY 1,2", [shownIds])) : [];
  const enqRows = shownIds.length ? await cached("cdir-enq:" + ck, 600_000, () => query<{ client_id: number; id: number; d: string | null; t: string | null; status: string | null; stage: string | null; mid: number | null; subject: string | null }>(
    "SELECT client_id, id, enquiry_date::text AS d, enquiry_type AS t, status, stage, sales_manager_id AS mid, subject FROM enquiries WHERE client_id = ANY($1::int[]) AND duplicate_of IS NULL AND source NOT IN ('Tally','Invoice (Credflow)') ORDER BY enquiry_date DESC NULLS LAST, id DESC", [shownIds])) : [];
  const cmOf = new Map(cmRows.map((r) => [r.id, r]));
  const mgrName = new Map(managers.map((m) => [m.id, m.name]));
  const enqOf = new Map<number, typeof enqRows>(); for (const e of enqRows) enqOf.set(e.client_id, [...(enqOf.get(e.client_id) ?? []), e]);
  const mixOf = new Map<number, Record<string, number>>(); for (const m of mixRows) mixOf.set(m.client_id, { ...(mixOf.get(m.client_id) ?? {}), [m.mid === null ? "none" : String(m.mid)]: m.n });
  const dayTxt = (d: string | null) => (d ? new Date(d + "T00:00:00").toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "2-digit" }) : "NA");
  const base = { q, tally: mode, lead, location, market, manager, industry, period: periodKey, st: stPick, act };
  const mk = (over: Partial<Record<keyof typeof base, string | string[] | undefined>>) => {
    const s = { ...base, ...over } as Record<string, string | string[] | undefined>;
    if (s.tally === "out") s.location = [];
    const n = new URLSearchParams();
    for (const [k, v] of Object.entries(s)) for (const x of Array.isArray(v) ? v : v ? [v] : []) n.append(k, x);
    if (!(s.tally === "out") && n.has("lead")) n.delete("lead");
    if (first(sp.pf)) n.set("pf", first(sp.pf)!);
    if (first(sp.pt)) n.set("pt", first(sp.pt)!);
    if (months.length && !("period" in over)) n.set("months", months.join(","));
    return `/clients?${n.toString()}`;
  };
  const toggle = (list: string[], v: string) => (list.includes(v) ? list.filter((x) => x !== v) : [...list, v]);
  const pill = (active: boolean) =>
    `rounded-md border px-3 py-1.5 text-sm font-medium ${active ? "border-red-600 bg-red-600 text-white" : "border-stone-300 bg-white text-stone-700 hover:border-red-300 hover:bg-red-50"}`;
  const big = (active: boolean) =>
    `rounded-lg border px-5 py-2 text-base font-bold ${active ? "border-red-600 bg-red-600 text-white" : "border-stone-300 bg-white text-stone-700 hover:border-red-300 hover:bg-red-50"}`;
  const noCounts = manager.length > 0; // company counts do not follow the sales-manager choice
  const nCl = noCounts ? "" : ` · ${stF.tally}`, nLd = noCounts ? "" : ` · ${stF.new + stF.match}`, nAll = noCounts ? "" : ` · ${stF.tally + stF.new + stF.match}`;
  const locs = Object.keys(st.byLoc).filter((k) => k !== "none").sort((a, b) => (st.byLoc[b] ?? 0) - (st.byLoc[a] ?? 0));
  const mkts = Object.keys(st.byMkt).filter((k) => k !== "none").sort((a, b) => (st.byMkt[b] ?? 0) - (st.byMkt[a] ?? 0));
  // a number opens the MAIN tracker for that company, all time, already in that status
  const JM: Record<string, string> = { to_quote: "toquote", pending_send: "toquote", with_manager: "withmgr", po_awaited: "quoted", po: "po" };
  const trackerFor = (cid: number, m: string) => `/?client=${cid}&period=all&tally=all&m=${m}&t=1${manager.map((x) => `&manager=${x}`).join("")}`;
  const cell = (n: number, cid: number, j: string, tone = "") =>
    n > 0 ? <Link className={`font-semibold hover:underline ${tone || "text-stone-800"}`} href={trackerFor(cid, JM[j] ?? "all")}>{n}</Link> : <span className="text-stone-300">0</span>;

  const H: Record<string, MenuOpt[]> = {};
  // a small ▾ in a column header: the same filters as the block above the table, one click away
  const HF = ({ opts }: { opts: MenuOpt[] }) => {
    if (!opts.length) return null;
    const active = opts.some((o) => o.on);
    return (
      <details className="relative ml-1 inline-block align-middle">
        <summary title="Filter this column" className={`cursor-pointer list-none rounded px-1 text-[10px] leading-4 [&::-webkit-details-marker]:hidden ${active ? "font-black text-red-600 hover:bg-red-100" : "text-stone-700 hover:bg-red-100"}`}>▾</summary>
        <div className="absolute left-0 top-5 z-40 max-h-72 w-56 overflow-auto rounded-lg border border-stone-300 bg-white py-1 text-[11px] font-normal normal-case tracking-normal text-black shadow-xl">
          {opts.map((o) => (
            <Link key={o.label} href={o.href} scroll={false} className={`flex items-center justify-between gap-3 px-2.5 py-1 ${o.on ? "bg-red-50 font-bold text-red-700" : "hover:bg-stone-100"}`}><span>{o.on ? "✓ " : ""}{o.label}</span><span className="tabular-nums">{o.n}</span></Link>
          ))}
        </div>
      </details>
    );
  };
  const exportQs = new URLSearchParams();
  if (q) exportQs.set("q", q);
  if (mode !== "all") exportQs.set("tally", mode);
  location.forEach((x) => exportQs.append("location", x));
  market.forEach((x) => exportQs.append("market", x));

  return (
    <>
      <PageHead title={mode === "in" ? "Clients" : mode === "out" ? "Leads" : "Clients & leads"}
        sub={`${rows.length < totalN ? `${rows.length} of ${totalN}` : rows.length} companies${period.label && periodKey !== "all" ? " · " + period.label : ""}${manager.length ? " · for the selected sales manager" : ""}`}
        right={<span className="flex gap-2"><Link href="/clients/duplicates" className={btnGhost}>Possible duplicates</Link><a href={`/api/export?what=clients&${exportQs.toString()}`} className={btnGhost}>Download Excel</a></span>} />

      {(() => {
        const opt = (label: string, n: number | undefined, href: string, on: boolean): MenuOpt => ({ label, n: n ?? 0, href, on });
        const presets: [string, string][] = [["all", "All time"], ["m0", "This month"], ["m1", "Last month"], ["d15", "Last 15 days"], ["d30", "Last 30 days"], ["fy0", "This FY"]];
        const hrefs = Object.fromEntries(presets.map(([k]) => [k, mk({ period: k })]));
        const hidden = Object.entries(sp).filter(([k]) => !["period", "pf", "pt", "months"].includes(k)).flatMap(([k, v]) => (Array.isArray(v) ? v : v ? [v] : []).map((x) => [k, x] as [string, string]));
        const now = new Date();
        const monthList = Array.from({ length: 72 }, (_, i) => { const d = new Date(now.getFullYear(), now.getMonth() - i, 1); return { v: `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`, l: d.toLocaleDateString("en-GB", { month: "short", year: "2-digit" }) }; });
        const actOpts = [opt("Active", actN.a, mk({ act: act === "active" ? undefined : "active" }), act === "active"), opt("Dormant", actN.d, mk({ act: act === "dormant" ? undefined : "dormant" }), act === "dormant")];
        const typeOpts = [opt("Existing clients", stF.tally, mk({ tally: mode === "in" ? "all" : "in" }), mode === "in"), opt("New leads", stF.new + stF.match, mk({ tally: mode === "out" ? "all" : "out" }), mode === "out")];
        const leadOpts = LEADS.map((l) => opt(l.label, bucketN(l.key), mk({ lead: l.key }), lead === l.key));
        const indOpts = INDUSTRIES.filter((k) => (indN.get(k) ?? 0) > 0 || industry.includes(k)).map((k) => opt(k, indN.get(k), mk({ industry: toggle(industry, k) }), industry.includes(k)));
        const locOpts = locs.map((k) => opt(k, stF.byLoc[k], mk({ location: toggle(location, k) }), location.includes(k)));
        const mktOpts = mkts.map((k) => opt(k, stF.byMkt[k], mk({ market: toggle(market, k) }), market.includes(k)));
        const mgrOpts = [...managers.map((m) => opt(m.name, mgrN.get(m.id), mk({ manager: toggle(manager, String(m.id)) }), manager.includes(String(m.id)))), opt("Unassigned (no sales manager)", mgrN.get(null), mk({ manager: toggle(manager, "none") }), manager.includes("none"))];
        Object.assign(H, { type: typeOpts, lead: leadOpts, ind: indOpts, loc: locOpts, mkt: mktOpts, mgr: mgrOpts });
        return (
          <div className="mb-4 w-fit max-w-full rounded-xl border border-stone-300 bg-white shadow-[0_1px_2px_rgba(28,25,23,0.06)]">
            <div className="flex flex-wrap items-stretch gap-3 px-3 py-3">
              <div className="flex flex-col justify-between gap-2"><span className="text-[10px] font-bold uppercase tracking-wide text-stone-500">Time</span>
                <PeriodSelect path="/clients" label={period.label} presets={presets} hrefs={hrefs} hidden={hidden} months={months} monthList={monthList} pf={first(sp.pf) ?? ""} pt={first(sp.pt) ?? ""} /></div>
              <div className="rounded-lg border border-sky-300 border-t-4 border-t-sky-500 bg-sky-50/60 px-2.5 pb-2 pt-1.5">
                <div className="mb-1.5 text-[10px] font-bold uppercase tracking-wide text-sky-800">Company filters</div>
                <div className="flex flex-wrap gap-1.5">
                  <FilterMenu compact label="Type of client" opts={typeOpts} />
                  <FilterMenu compact label="Active / dormant" opts={actOpts} />
                  {mode === "out" && <FilterMenu compact label="Lead status" opts={leadOpts} />}
                  <FilterMenu compact label="Industry" opts={indOpts} />
                  {mode !== "out" && <FilterMenu compact label="Location" opts={locOpts} />}
                  <FilterMenu compact label="Domestic / export" opts={mktOpts} />
                </div>
              </div>
              <div className="rounded-lg border border-amber-300 border-t-4 border-t-amber-500 bg-amber-50/60 px-2.5 pb-2 pt-1.5">
                <div className="mb-1.5 text-[10px] font-bold uppercase tracking-wide text-amber-800">Enquiry filters</div>
                <div className="flex gap-1.5"><FilterMenu compact label="Sales manager" opts={mgrOpts} /></div>
              </div>
              <form className="flex items-end gap-2">
                <input type="hidden" name="tally" value={mode} />
                {lead && <input type="hidden" name="lead" value={lead} />}
                <input type="hidden" name="period" value={periodKey} />
                {months.length > 0 && <input type="hidden" name="months" value={months.join(",")} />}
                {location.map((x) => <input key={"l" + x} type="hidden" name="location" value={x} />)}
                {market.map((x) => <input key={"m" + x} type="hidden" name="market" value={x} />)}
                {manager.map((x) => <input key={"s" + x} type="hidden" name="manager" value={x} />)}
                {industry.map((x) => <input key={"i" + x} type="hidden" name="industry" value={x} />)}
                {stPick && <input type="hidden" name="st" value={stPick} />}
                <LiveSearch name="q" defaultValue={q} placeholder="Search a company by name" className={inputCls + " w-56"} />
                <button className={btnCls}>Search</button>
              </form>
              <Link href="/clients?tally=all" className="self-end pb-1 text-[11px] font-semibold text-stone-500 underline hover:text-red-700">Clear all</Link>
            </div>
          </div>
        );
      })()}

      <div className="overflow-x-auto rounded-xl border border-stone-200 bg-white shadow-sm">
        <AutoCloseMenus />
        <table className="w-full min-w-[1000px] text-sm">
          <thead className="bg-stone-50 text-left text-xs uppercase tracking-wide text-stone-500">
            <tr>
              <th className="p-3">#</th>
              <th className="p-3">Company</th>
              <th className="p-3">Type<HF opts={H.type ?? []} /></th>
              {mode !== "out" && <th className="p-3">Location<HF opts={H.loc ?? []} /></th>}
              <th className="p-3">Industry<HF opts={H.ind ?? []} /></th><th className="p-3">Market<HF opts={H.mkt ?? []} /></th><th className="p-3">Sales manager<HF opts={H.mgr ?? []} /></th>
              <th className="p-3 text-right">Enquiries</th>
              <th className="p-3 text-right" title="no quotation made yet">To quote</th>
              <th className="p-3 text-right" title="drafted / waiting approval / approved, not sent">Pending send</th>
              <th className="p-3 text-right" title="given to the sales manager, not confirmed sent">With manager</th>
              <th className="p-3 text-right" title="quotation sent, no PO yet">Quotation sent</th>
              <th className="p-3 text-right">PO received</th>
              <th className="p-3" title="mails linked to this company, by mailbox">Mail from</th>
              <th className="p-3">Last enquiry</th>
              {mode !== "in" && <th className="p-3">Lead status<HF opts={H.lead ?? []} /></th>}
            </tr>
          </thead>
          <tbody>
            {rows.map((c, n) => (
              <tr key={c.id} className="border-t border-stone-100 hover:bg-stone-50">
                <td className="p-3 align-top text-xs font-bold text-stone-950">{n + 1}</td>
                <td className="p-3">
                  <Link href={`/clients/${c.id}`} className="font-medium text-red-700 hover:underline">{c.name}</Link>
                  {!c.in_tally && c.best && <Link href="/clients/sort#match" className="ml-2 rounded-full bg-amber-100 px-2 py-0.5 text-[11px] text-amber-800">maybe {c.best}</Link>}
                  <details className="mt-1 text-[12.5px] text-stone-950">
                    <summary className="cursor-pointer list-none font-semibold underline hover:text-red-700 [&::-webkit-details-marker]:hidden">Contacts · {(contactsBy.get(c.id) ?? []).length} · see / add</summary>
                    <div className="mt-1.5 w-[34rem] max-w-[80vw] rounded-lg border border-stone-400 bg-white p-2.5 shadow-md">
                      {(contactsBy.get(c.id) ?? []).length ? (
                        <table className="w-full text-left text-[12.5px]">
                          <tbody>
                            {(contactsBy.get(c.id) ?? []).map((p, i) => (
                              <tr key={i} className="border-t border-stone-200 first:border-0">
                                <td className="py-1 pr-2 font-semibold">{p.name ?? "—"}</td>
                                <td className="py-1 pr-2">{p.designation ?? ""}</td>
                                <td className="whitespace-nowrap py-1 pr-2">{[p.phone, p.phone2].filter(Boolean).join(", ") || "no phone"}</td>
                                <td className="py-1">{[p.email, p.email2].filter(Boolean).join(", ") || "no email"}</td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      ) : <div>No contacts saved yet.</div>}
                      <ContactUpload clientId={c.id} />
                      <AddContact clientId={c.id} back={mk({})} />
                    </div>
                  </details>
                </td>
                <td className="whitespace-nowrap p-3"><span className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${c.in_tally ? "bg-emerald-100 text-emerald-900" : "bg-sky-100 text-sky-900"}`}>{c.in_tally ? "Existing client" : "New lead"}</span>{c.in_tally ? <span className={`ml-1 rounded-full px-2 py-0.5 text-[11px] font-semibold ${c.active ? "bg-green-100 text-green-900" : "bg-stone-200 text-stone-700"}`}>{c.active ? "Active" : "Dormant"}</span> : null}</td>
                {mode !== "out" && <td className="p-3">{c.in_tally && c.loc ? c.loc : <span className="text-stone-300">—</span>}</td>}
                <td className="p-3 text-xs">{c.ind ? <Link className="hover:text-red-700 hover:underline" href={mk({ industry: [c.ind] })}>{c.ind}</Link> : "—"}</td>
                <td className="p-3">{c.mkt ?? "—"}</td>
                <td className="p-3 align-top">
                  {(() => {
                    const cm = cmOf.get(c.id); const mix = mixOf.get(c.id) ?? {}; const total = Object.values(mix).reduce((a, b) => a + b, 0); const es = enqOf.get(c.id) ?? [];
                    const allowed = new Set([cm?.cm, cm?.sm].filter((v): v is number => !!v));
                    const stray = allowed.size > 0 && es.some((e) => e.mid === null || !allowed.has(e.mid));
                    const entries = Object.entries(mix).sort((a, b) => (a[0] === "none" ? 1 : b[0] === "none" ? -1 : b[1] - a[1]));
                    return (
                      <>
                        {total === 0 ? <span className="text-stone-400">—</span> : (
                          <div className="flex flex-wrap items-center gap-1">
                            {entries.map(([k, v]) => k === "none"
                              ? <span key={k} className="rounded bg-red-100 px-1.5 py-0.5 text-[12px] font-semibold text-red-700">Unassigned {v}</span>
                              : <span key={k} className="rounded bg-stone-100 px-1.5 py-0.5 text-[12px] font-semibold text-black">{mgrName.get(parseInt(k, 10)) ?? "?"} {v}</span>)}
                          </div>
                        )}
                        {stray ? <div className="mt-0.5 text-[11px] font-semibold text-amber-800">some enquiries are with someone else</div> : null}
                        <details className="mt-1 text-[12px] text-black">
                          <summary className="cursor-pointer list-none font-semibold underline hover:text-red-700 [&::-webkit-details-marker]:hidden">Assign{cm?.cm ? ": " + (mgrName.get(cm.cm) ?? "?") + (cm.sm ? " + " + (mgrName.get(cm.sm) ?? "?") : "") : ""} · enquiries</summary>
                          <div className="mt-1.5">
                            <CompanyManagerSelect clientId={c.id} company={c.name} current={cm?.cm ?? null} second={cm?.sm ?? null} managers={managers.map((m) => ({ id: m.id, name: m.name }))} counts={mix} total={total} />
                          </div>
                          {es.length ? (
                            <table className="mt-1.5 w-64 text-[11.5px]"><tbody>
                              {es.slice(0, 30).map((e) => (
                                <tr key={e.id} className="border-t border-stone-100 first:border-0">
                                  <td className="whitespace-nowrap py-0.5 pr-1.5">{dayTxt(e.d)}</td>
                                  <td className="py-0.5 pr-1.5"><Link href={`/enquiries/${e.id}`} className="underline decoration-stone-400 underline-offset-2 hover:text-red-700">{e.status === "lost" ? "lost" : e.stage ?? e.status}</Link></td>
                                  <td className="whitespace-nowrap py-0.5 font-semibold">{e.mid ? (mgrName.get(e.mid) ?? "?") : <span className="rounded bg-red-100 px-1 text-red-700">Unassigned</span>}</td>
                                </tr>
                              ))}
                            </tbody></table>
                          ) : null}
                          {es.length > 30 ? <div className="mt-0.5 text-[11px] text-stone-600">first 30 of {es.length}</div> : null}
                        </details>
                      </>
                    );
                  })()}
                </td>
                <td className="p-3 text-right"><Link className="font-semibold hover:underline" href={trackerFor(c.id, "all")}>{c.enq}</Link></td>
                <td className="p-3 text-right">{cell(c.to_quote, c.id, "to_quote", "text-red-600")}</td>
                <td className="p-3 text-right">{cell(c.pending_send, c.id, "pending_send", "text-amber-700")}</td>
                <td className="p-3 text-right">{cell(c.with_manager, c.id, "with_manager", "text-amber-700")}</td>
                <td className="p-3 text-right">{cell(c.po_awaited, c.id, "po_awaited", "text-red-600")}</td>
                <td className="p-3 text-right">{cell(c.po, c.id, "po", "text-emerald-700")}</td>
                <td className="whitespace-nowrap p-3 text-xs">{c.mk ? <span className="mr-1 rounded bg-sky-100 px-1.5 py-0.5 font-semibold text-sky-900">marketing {c.mk}</span> : null}{c.inf ? <span className="rounded bg-amber-100 px-1.5 py-0.5 font-semibold text-amber-900">info {c.inf}</span> : null}{!c.mk && !c.inf ? <span className="text-stone-300">—</span> : null}</td>
                <td className="whitespace-nowrap p-3 text-xs">{c.last ?? "—"}</td>
                {mode !== "in" && (
                  <td className="p-3">
                    {c.in_tally ? <span className="text-xs text-stone-400">client</span> : (
                      <form action={setLeadBucket} className="flex items-center gap-1">
                        <input type="hidden" name="id" value={c.id} />
                        <input type="hidden" name="back" value={backHref} />
                        <select name="bucket" defaultValue={c.bucket} className="rounded border border-stone-300 bg-white px-1 py-0.5 text-xs">
                          <option value="active">Active</option>
                          <option value="dormant">Dormant</option>
                          <option value="lost">Lost</option>
                        </select>
                        <button className="rounded border border-stone-300 px-1.5 py-0.5 text-xs hover:bg-stone-50">Set</button>
                      </form>
                    )}
                  </td>
                )}
              </tr>
            ))}
            {rows.length === 0 && <tr><td colSpan={14} className="p-8 text-center text-stone-400">No companies match.</td></tr>}
          </tbody>
        </table>
        {rows.length < totalN ? (
          <div className="flex flex-wrap items-center gap-3 border-t border-stone-200 px-4 py-3 text-[13px] text-black">
            <span className="font-semibold">Showing {rows.length} of {totalN}</span>
            <Link href={`${mk({})}&n=${Math.min(lim + 100, 1200)}`} scroll={false} className="rounded-lg border border-black bg-white px-3 py-1 font-semibold hover:bg-stone-100">Show 100 more</Link>
            <Link href={`${mk({})}&n=1200`} scroll={false} className="rounded-lg border border-black bg-white px-3 py-1 font-semibold hover:bg-stone-100">Show all</Link>
          </div>
        ) : null}
      </div>
      {rows.length === 200 && <p className="mt-2 text-xs text-stone-500">Showing the 200 busiest — narrow with the buttons or search.</p>}
    </>
  );
}

