import { deleteUnsentRevision } from "@/lib/actions";
import { shortQuoteNo } from "@/lib/enqno";
import ColResize from "@/components/ColResize";
import AutoCloseMenus from "@/components/AutoCloseMenus";
import PeriodSelect from "@/components/PeriodSelect";
import TallySync from "@/components/TallySync";
import MailNow from "@/components/MailNow";
import MoneyDash from "@/components/MoneyDash";
import ClientsView from "@/components/ClientsView";
import ViewTabs from "@/components/ViewTabs";
import FilterMenu from "@/components/FilterMenu";
import { routeLabel } from "@/lib/mailRoute";
import { rollerCondition } from "@/lib/rollerSearch";
import { benchValues, rowValue, sumValue } from "@/lib/value";
import { redirect } from "next/navigation";
import Link from "@/components/NoPrefetchLink";
import { Fragment, Suspense } from "react";
import { industryOptions, type Filters } from "@/lib/dashboardData";
import { INDUSTRIES } from "@/lib/industry";
import { clientStats, listClientsForPicker, listSalesManagers, segmentOptions } from "@/lib/data";
import { periodOptions, resolvePeriod } from "@/lib/period";
import FilterBar from "@/components/FilterBar";
import { Card, PageHead, fmtDate, money } from "@/components/ui";
import { typeLabel } from "@/lib/stages";
import { inrShort, valueAtStake } from "@/lib/estimate";
import { waitingSplit } from "@/lib/mailSync";
import StatusPicker from "@/components/StatusPicker";
import EditCell from "@/components/EditCell";
import CompanySearch from "@/components/CompanySearch";
import OrdersStrip from "@/components/OrdersStrip";
import QuoteSearch from "@/components/QuoteSearch";
import RollerSearch from "@/components/RollerSearch";
import CompanyColumnFilter from "@/components/CompanyColumnFilter";
import ResetWidths from "@/components/ResetWidths";
import { ReviewedBox } from "@/components/ReviewControls";
import { AddFiles } from "@/components/AddFiles";
import { RemoveFile } from "@/components/RemoveFile";
import { QuoteSheet } from "@/components/QuoteSheet";
import { trailFor } from "@/lib/trail";
import { PoCheckMenu, type PoCand } from "@/components/PoCheckMenu";
import ContactUpload from "@/components/ContactUpload";
import { companies, healthOf, HEALTH_HELP, HEALTH_LABEL, daysSince } from "@/lib/metrics";
import { query } from "@/lib/db";
import { ACT_BTN, SEE_LINK, Doc, Dot, type DotState, FileLink, Mail, MailLink, Miss, More, OPEN_BTN, Stamp } from "@/components/TrackerBits";
import { docHref } from "@/lib/files";
import RollSelect from "@/components/RollSelect";
import { AGE_BUCKETS, ageKey, enquiryDetail, flagsOf, enquiryRows, J_LABEL, OPEN_STATES, passes, srcKey, stageDetail, stateOf, type ERow, type JState, type RowFilter } from "@/lib/rows";

type SP = Promise<Record<string, string | string[] | undefined>>;
const first = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) || undefined;
const many = (v: string | string[] | undefined) => (v === undefined ? [] : Array.isArray(v) ? v : [v]).filter(Boolean);
const STATE_TONE: Record<JState, string> = {
  toquote: "bg-red-50 text-red-700", withmgr: "bg-sky-50 text-sky-800", quoted: "bg-amber-50 text-amber-800", po: "bg-emerald-50 text-emerald-800", lost: "bg-stone-100 text-stone-700", dormant: "bg-stone-100 text-stone-600",
};
const NUM_TONE: Record<JState, string> = { toquote: "text-red-600", withmgr: "text-sky-700", quoted: "text-amber-700", po: "text-emerald-700", lost: "text-stone-700", dormant: "text-stone-600" };
// the seven kinds of job work (one, two or all three of recoating / grinding / repair)
const JW_KINDS = ["Recoating", "Grinding", "Repair", "Recoating + Grinding", "Recoating + Repair", "Grinding + Repair", "Recoating + Grinding + Repair"];
const LIMIT = 50;
const STATES: JState[] = ["toquote", "withmgr", "quoted", "po", "lost", "dormant"];

// column groups of the tracker, banded like the master sheet
const GROUPS = [
  { k: "journey", label: "Timeline" },
  { k: "contact", label: "Company & contact" },
  { k: "roll", label: "Roll" },
  { k: "status", label: "Notes" },
] as const;
const DEFAULT_COLS = "journey";
const VIA: Record<string, string> = { email: "email", manager_whatsapp: "by manager · WhatsApp", manager_email: "by manager · mail", manager_other: "by manager", manual: "marked sent" };
const short = (d: string | null | undefined) => (d ? fmtDate(d).replace(/ 20(\d\d)$/, " ’$1") : "");

/** Everything that happened on an enquiry, newest first: what the journey page tells in full. */
const eventsOf = (r: ERow): { d: string; t: string; k: number }[] => {
  const e: { d: string; t: string; k: number }[] = [];
  const day = (x: string | null | undefined) => (x ? String(x).slice(0, 10) : null);
  if (day(r.d)) e.push({ d: day(r.d)!, t: "Enquiry received", k: 0 });
  for (const q of r.quotes_all) {
    const n = shortQuoteNo(q.no);
    if (day(q.date)) e.push({ d: day(q.date)!, t: `Quotation ${n}${q.rev > 0 ? " R" + q.rev : ""} made`, k: 1 });
    if (day(q.sent_at)) e.push({ d: day(q.sent_at)!, t: `Quotation ${n}${q.rev > 0 ? " R" + q.rev : ""} sent to client`, k: 2 });
  }
  for (const x of r.pos_all) if (day(x.date)) e.push({ d: day(x.date)!, t: `PO ${x.no ?? ""} received`.replace("  ", " "), k: 3 });
  for (const j of r.jobs) if (day(j.date)) e.push({ d: day(j.date)!, t: `Challan ${j.challan_in_no ?? ""} received`.replace("  ", " "), k: 4 });
  for (const x of r.pis_all) if (day(x.date)) e.push({ d: day(x.date)!, t: `PI ${x.no ?? ""} made`.replace("  ", " "), k: 5 });
  for (const x of r.invs_all) if (day(x.date)) e.push({ d: day(x.date)!, t: `Invoice ${x.no ?? ""}`.trim(), k: 6 });
  for (const x of r.pays_all) if (day(x.date)) e.push({ d: day(x.date)!, t: `Payment received${x.amt ? " " + inrShort(x.amt) : ""}`, k: 7 });
  return e.sort((a, b) => b.d.localeCompare(a.d) || b.k - a.k);
};
const stageText = (r: ERow) => (r.status === "lost" && !r.po ? "Lost" : r.pays_all.length || (r.invs_all.length && r.invs_all.every((x) => x.tally && !(x.pending && x.pending > 0))) ? "Paid" : r.invs_all.length ? "Invoiced" : r.pis_all.length ? "PI made" : r.pos_all.length ? "PO received" : r.quotes_all.some((x) => !!x.sent_at) ? "Quotation sent" : r.quotes_all.length || r.has_quote ? "Quotation made" : "Enquiry");
const daysAgo = (d: string | null) => (d ? Math.max(0, Math.floor((Date.now() - new Date(d).getTime()) / 86_400_000)) : null);

export default async function Dashboard({ searchParams }: { searchParams: SP }) {
  (globalThis as unknown as { __lastHit?: number }).__lastHit = Date.now(); // the background mail check waits while the tracker is in use
  const sp = await searchParams;
  if (Object.keys(sp).length === 0) redirect("/?period=m0&tally=all&m=all");
  if (first(sp.v) === "cli" && many(sp.client).length === 0) return <ClientsView sp={sp} />;
  // the tracker as it is filtered now, so a page opened from a row can come back to it
  const here = encodeURIComponent("/?" + new URLSearchParams(Object.entries(sp).flatMap(([k, v]) => many(v).map((x) => [k, x]))).toString());
  const months = (first(sp.months) ?? "").split(",").filter((x) => /^\d{4}-\d{2}$/.test(x));
  const period = resolvePeriod(months.length ? "ms" : first(sp.period), new Date(), { from: first(sp.pf), to: first(sp.pt), months });
  const mode: "in" | "out" | "all" = first(sp.tally) === "out" ? "out" : first(sp.tally) === "all" ? "all" : "in";
  const rf: RowFilter = {
    mode, location: many(sp.location), market: many(sp.market), industry: many(sp.industry), type: many(sp.type), jw: many(sp.jw), roll: many(sp.roll),
    manager: many(sp.manager), bucket: many(sp.bucket), client: many(sp.client), age: many(sp.age), source: many(sp.source), asg: many(sp.asg),
    step: (first(sp.step) ?? "").split(",").filter((x) => x.includes(":")),
  };
  const m: JState | "open" | "all" = (STATES as string[]).includes(first(sp.m) ?? "") ? (first(sp.m) as JState) : first(sp.m) === "all" ? "all" : "open";
  const oneCompany = many(sp.client).length === 1;
  const cols = new Set((first(sp.cols) ?? DEFAULT_COLS).split(",").filter(Boolean));

  const wsplit = await waitingSplit();
  const coRows = oneCompany
    ? await companies({ mode: "all", location: [], market: [], industry: [], type: [], jw: [], manager: [], bucket: [], client: rf.client })
    : [];
  const emb = first(sp.emb) === "1"; // shown inside a company page: just the table, none of the dashboard header, filters or totals
  const trackerOnly = first(sp.t) === "1"; // a company picked from the tracker's own filter / its name: just that company's rows in the tracker, not the company card
  const co = trackerOnly ? null : (coRows[0] ?? null);
  const coContacts = co
    ? await query<{ name: string | null; designation: string | null; email: string | null; phone: string | null; email2: string | null; phone2: string | null }>(
        `SELECT name, designation, email, phone, email2, phone2 FROM contacts WHERE client_id=$1 AND COALESCE(email,'') !~* '(credflow|ashokaroll|amdllp|mailer-daemon|noreply|no-reply)'
         ORDER BY is_primary DESC, (name IS NULL), name LIMIT 30`, [co.id])
    : [];
  const coAddr = co
    ? await query<{ address: string | null; city: string | null; state: string | null; gst_no: string | null }>(
        `SELECT address, city, state, gst_no FROM client_addresses WHERE client_id=$1 UNION ALL SELECT address, city, state, gst_no FROM clients WHERE id=$1 AND (address IS NOT NULL OR city IS NOT NULL OR gst_no IS NOT NULL) AND NOT EXISTS (SELECT 1 FROM client_addresses WHERE client_id=$1)`, [co.id])
    : [];

  const waitingMail = wsplit.fresh + wsplit.replies;
  const [allRaw, seg, inds, users, clientList, wmRaw] = await Promise.all([
    enquiryRows(null, null), segmentOptions(), industryOptions(), listSalesManagers(), listClientsForPicker(), enquiryRows(null, null, "withmgr"),
  ]);

  // an enquiry belongs to the period if it came in then OR something happened on it then (quotation made/sent, PO) - so the latest quotations never vanish because the enquiry arrived last month
  const inPer = (d: string | null | undefined) => !!d && (months.length ? months.includes(d.slice(0, 7)) : (!period.from || d >= period.from) && (!period.to || d <= period.to));
  // inside a period filter, what happened BEFORE the period is shown faded: the row is here because something new happened in the period
  const periodStart = months.length ? [...months].sort()[0] + "-01" : period.from; // faded = happened BEFORE the chosen period; something that happened after it (a PO in the next month) is real news and stays normal
  const oldDate = (_d: string | null | undefined) => ""; // everything stays black: nothing is faded any more
  // a month's enquiries = those received in it (verbal ones included) PLUS those a quotation was made, handed over or sent on in it
  // a month's enquiries = those received in it PLUS those a quotation was made / handed over / sent on in it (a quotation sent is an enquiry of that month, even if it was never saved as one). Nothing else: no mails, POs, or old quotations still waiting.
  // a month's enquiries = by the enquiry's own date (client mail, or told verbally and noted); only an enquiry made by us on the basis of a quotation ("no enquiry received") counts by the day its quotation went
  const effDate = (r: ERow) => (r.noenq ? (r.first_q ?? r.d) : r.d);
  // "Show by": which date the chosen period applies to - the enquiry's own date (default), or when a quotation went out, a PO / invoice / payment was received
  const SB_KEYS = { quote: "q", po: "po", inv: "inv", pay: "pay" } as const;
  const sb = (first(sp.sb) ?? "") in SB_KEYS ? (first(sp.sb) as keyof typeof SB_KEYS) : null;
  const datesOf = (r: ERow): string[] => (sb ? (r.dates?.[SB_KEYS[sb]] ?? []) : [effDate(r) ?? ""]).filter(Boolean).map((d) => d.slice(0, 10));
  const keyDate = (r: ERow, asc: boolean) => { if (!sb) return effDate(r) ?? ""; const ds = datesOf(r).filter(inPer).sort(); return ds.length ? (asc ? ds[0] : ds[ds.length - 1]) : (effDate(r) ?? ""); };
  const all = allRaw.filter((r) => datesOf(r).some(inPer));

  // ---- everything is counted from this one list: enquiries received in the chosen period
  const rows = all.filter((r) => passes(r, rf));
  const count = (skip: keyof RowFilter, pick: (r: ERow) => string | null) => {
    const o: Record<string, number> = {};
    for (const r of all) if (passes(r, rf, skip)) { const k = pick(r); if (k) o[k] = (o[k] ?? 0) + 1; }
    return o;
  };
  const companiesIn = (pred: (r: ERow) => boolean) => new Set(all.filter((r) => passes(r, rf, "mode") && pred(r)).map((r) => r.client_id)).size;
  const counts = {
    tally: { in: companiesIn((r) => r.in_tally), out: companiesIn((r) => !r.in_tally) },
    location: count("location", (r) => (r.in_tally ? r.loc : null)),
    market: count("market", (r) => r.mkt),
    type: count("type", (r) => r.typ),
    jw: Object.fromEntries(["Recoating", "Grinding", "Repair", "Unspecified"].map((k) => [k, all.filter((r) => passes(r, rf, "jw") && r.typ === "jobwork" && (k === "Unspecified" ? !(r.jw ?? "").trim() : (r.jw ?? "").toLowerCase().includes(k.toLowerCase()))).length])),
    industry: count("industry", (r) => r.industry),
    manager: count("manager", (r) => (r.mid !== null ? String(r.mid) : null)),
    bucket: count("bucket", (r) => (r.in_tally ? null : r.bucket)),
  };
  const unfiltered = period.from === null && period.to === null && !rf.location.length && !rf.market.length && !rf.industry.length && !rf.type.length && !rf.jw.length && !rf.manager.length && !rf.bucket.length && !rf.client.length && !rf.age.length;
  if (unfiltered) { const t = await clientStats({}); counts.tally = { in: t.tally, out: t.new + t.match }; }

  // the matrix: who (existing client / lead) x where the enquiry is in the journey
  const base = all.filter((r) => passes(r, rf, "mode"));
  const cell = (who: "in" | "out" | "all", s: JState | "open" | "all") =>
    base.filter((r) => (who === "all" || (who === "in") === r.in_tally) && (s === "all" || (s === "open" ? (OPEN_STATES as string[]).includes(stateOf(r)) : stateOf(r) === s))).length;
  const companyCount = (who: "in" | "out" | "all") => new Set(base.filter((r) => who === "all" || (who === "in") === r.in_tally).map((r) => r.client_id)).size;
  const WHO: { k: "in" | "out" | "all"; label: string }[] = [
    { k: "in", label: "Existing clients" }, { k: "out", label: "New leads" }, { k: "all", label: "All enquiries" },
  ];

  const tile = (st: JState) => {
    const x = base.filter((r) => stateOf(r) === st);
    return { n: x.length, cl: x.filter((r) => r.in_tally).length, ld: x.filter((r) => !r.in_tally).length };
  };
  // a quotation waiting with the sales manager stays visible whatever month it came in, so it cannot drop off the list
  const haveIds = new Set(all.map((r) => r.id));
  const extraMgr = m === "withmgr" ? wmRaw.filter((r) => !haveIds.has(r.id) && passes(r, rf)) : []; // all-time 'with manager' only when that status is asked for
  const bench = await benchValues();
  const tPending = tile("toquote"), tSent = tile("quoted");
  const mgrNow = [...base.filter((r) => stateOf(r) === "withmgr"), ...extraMgr];
  const tMgr = { n: mgrNow.length, cl: mgrNow.filter((r) => r.in_tally).length, ld: mgrNow.filter((r) => !r.in_tally).length };
  const ageKeyOf = (r: ERow) => ageKey(r.d);
  // count and money for every status (with the current filters); a quotation waiting with a manager counts whatever month it came in
  const byState = (st: JState) => (st === "withmgr" ? [...rows.filter((r) => stateOf(r) === "withmgr"), ...extraMgr] : rows.filter((r) => stateOf(r) === st));
  const SUMS = Object.fromEntries(STATES.map((st) => [st, sumValue(byState(st), bench)])) as Record<JState, ReturnType<typeof sumValue>>;
  const SUM_OPEN = sumValue([...byState("toquote"), ...byState("withmgr"), ...byState("quoted")], bench);
  const SUM_ALL = sumValue(rows, bench);
  const dash = (set: Record<string, string | null>) => {
    const n = new URLSearchParams();
    for (const [k, v] of Object.entries(sp)) for (const x of Array.isArray(v) ? v : v ? [v] : []) n.append(k, x);
    for (const [k, v] of Object.entries(set)) { n.delete(k); if (v !== null) n.set(k, v); }
    if (!("n" in set)) n.delete("n"); // a new filter starts from the first rows again
    return `/?${n.toString()}`;
  };
  const toggleCol = (k: string) => {
    const s = new Set(cols);
    if (s.has(k)) s.delete(k); else s.add(k);
    return dash({ cols: GROUPS.map((g) => g.k).filter((x) => s.has(x)).join(",") || "journey" });
  };

  // ---- the second layer: break the selected block down by one thing, one click to narrow
  const BY = [{ k: "manager", l: "Sales manager" }, { k: "age", l: "Waiting" }, { k: "who", l: "Clients / leads" }, { k: "work", l: "Work" }, { k: "industry", l: "Industry" }];
  const by = BY.some((b) => b.k === first(sp.by)) ? first(sp.by)! : ""; // no break-down until one is chosen
  const inState = (r: ERow) => (m === "open" ? (OPEN_STATES as string[]).includes(stateOf(r)) : m === "all" ? true : stateOf(r) === m);
  const tally = (skip: keyof RowFilter, key: (r: ERow) => string | null) => {
    const o = new Map<string, number>();
    for (const r of all) if (inState(r) && passes(r, rf, skip)) { const k = key(r); if (k !== null) o.set(k, (o.get(k) ?? 0) + 1); }
    return o;
  };
  type Opt = { label: string; n: number; href: string; on: boolean; tone?: string };
  const pick1 = (param: string, v: string, cur: string[]) => dash({ [param]: cur.length === 1 && cur[0] === v ? null : v });
  const optsFor = (by: string): Opt[] => {
    if (!by) return [];
    if (by === "manager") {
      const c = tally("manager", (r) => (r.mid === null ? "none" : String(r.mid)));
      // every manager who holds enquiries, whether or not they are on the sales-manager list
      const names = new Map<string, string>();
      for (const r of all) if (r.mid !== null && r.manager) names.set(String(r.mid), r.manager);
      const rows2: Opt[] = [...c.keys()].filter((k) => k !== "none").map((k) => ({ label: names.get(k) ?? users.find((u) => String(u.id) === k)?.name ?? k, n: c.get(k) ?? 0, href: pick1("manager", k, rf.manager), on: rf.manager.includes(k) }));
      rows2.sort((a, b) => b.n - a.n);
      return [{ label: "Unassigned", n: c.get("none") ?? 0, href: pick1("manager", "none", rf.manager), on: rf.manager.includes("none"), tone: "text-red-700" }, ...rows2];
    }
    if (by === "age") {
      const c = tally("age", (r) => ageKeyOf(r));
      return AGE_BUCKETS.map((b) => ({ label: b.l, n: c.get(b.k) ?? 0, href: pick1("age", b.k, rf.age), on: rf.age.includes(b.k) }));
    }
    if (by === "who") {
      const c = new Map<string, number>(); // every enquiry in the period, whatever its state, so it matches the table
      for (const r of all) if (passes(r, rf, "mode")) { const k = r.in_tally ? "in" : "out"; c.set(k, (c.get(k) ?? 0) + 1); }
      return [{ label: "Existing clients", v: "in" }, { label: "New leads", v: "out" }].map((x) => ({ label: x.label, n: c.get(x.v) ?? 0, href: dash({ tally: mode === x.v ? "all" : x.v }), on: mode === x.v }));
    }
    if (by === "work") {
      const c = tally("type", (r) => r.typ);
      return [{ label: "Jobwork", v: "jobwork" }, { label: "New roll", v: "new_roll" }].map((x) => ({ label: x.label, n: c.get(x.v) ?? 0, href: pick1("type", x.v, rf.type), on: rf.type.includes(x.v) }));
    }
    const c = tally("industry", (r) => r.industry);
    return [...c.entries()].filter(([k]) => (INDUSTRIES as readonly string[]).includes(k)).sort((a, b) => b[1] - a[1]).map(([k, n]) => ({ label: k, n, href: pick1("industry", k, rf.industry), on: rf.industry.includes(k) }));
  };
  // filters that sit on the column headers
  const plain = (param: "location" | "market" | "source", key: (r: ERow) => string | null, order?: string[]): Opt[] => {
    const c = tally(param, key);
    const keys = [...c.keys()].sort((a, b) => (order ? order.indexOf(a) - order.indexOf(b) : (c.get(b) ?? 0) - (c.get(a) ?? 0)));
    return keys.map((k) => ({ label: k, n: c.get(k) ?? 0, href: pick1(param, k, rf[param]), on: rf[param].includes(k) }));
  };
  const locOpts = plain("location", (r) => (r.in_tally ? r.loc : null));
  const mktOpts = plain("market", (r) => r.mkt);
  const srcOpts = plain("source", (r) => srcKey(r.source));
  const asgOpts: Opt[] = (() => {
    const c = tally("asg", (r) => (r.mid !== null ? "yes" : "no"));
    return [{ label: "Assigned", k: "yes" }, { label: "Not assigned yet", k: "no" }].map((x) => ({ label: x.label, n: c.get(x.k) ?? 0, href: pick1("asg", x.k, rf.asg), on: rf.asg.includes(x.k) }));
  })();
  const statusOpts: Opt[] = [["open", "Open (not yet PO / lost)"], ["all", "All"], ["toquote", "Quotation due"], ["withmgr", "With manager"], ["quoted", "Quotation sent"], ["po", "PO received"], ["lost", "Lost"], ["dormant", "Dormant"]].map(([k, l]) => ({
    label: l, n: k === "all" ? rows.length : k === "open" ? [...OPEN_STATES].reduce((a, st) => a + byState(st).length, 0) : byState(k as JState).length, href: dash({ m: k }), on: m === k,
  }));

  // companies view: the same filters, one line per company
  const coView = first(sp.view) === "co";
  type CoLine = { id: number; name: string; in_tally: boolean; industry: string | null; loc: string | null; mkt: string | null; mgrs: Map<string, number>; n: number; toquote: number; withmgr: number; quoted: number; po: number; lost: number; last: string | null; open: number };
  const coList: CoLine[] = [];
  if (coView) {
    const m2 = new Map<number, CoLine>();
    for (const r of rows) {
      const a = m2.get(r.client_id) ?? { id: r.client_id, name: r.company, in_tally: r.in_tally, industry: r.industry, loc: r.in_tally ? r.loc : null, mkt: r.mkt, mgrs: new Map(), n: 0, toquote: 0, withmgr: 0, quoted: 0, po: 0, lost: 0, last: null, open: 0 };
      const st = stateOf(r);
      a.n++; if (r.d && (!a.last || r.d > a.last)) a.last = r.d;
      if (r.manager) a.mgrs.set(r.manager, (a.mgrs.get(r.manager) ?? 0) + 1);
      if (st === "toquote") a.toquote++; else if (st === "withmgr") a.withmgr++; else if (st === "quoted") a.quoted++; else if (st === "po") a.po++; else if (st === "lost") a.lost++;
      if (st === "toquote" || st === "withmgr" || st === "quoted") a.open += rowValue(r, bench).v;
      m2.set(r.client_id, a);
    }
    if (unfiltered) {
      // companies that have never enquired still count as companies
      const none = await query<{ id: number; name: string; in_tally: boolean; industry: string | null; loc: string | null; mkt: string | null }>(
        `SELECT c.id, c.name, c.in_tally, c.industry, c.serviced_from AS loc, c.market_type AS mkt FROM clients c WHERE NOT c.hidden AND NOT c.not_a_company ${mode === "in" ? "AND c.in_tally" : mode === "out" ? "AND NOT c.in_tally" : ""}`);
      for (const c of none) if (!m2.has(c.id)) m2.set(c.id, { id: c.id, name: c.name, in_tally: c.in_tally, industry: c.industry, loc: c.in_tally ? c.loc : null, mkt: c.mkt, mgrs: new Map(), n: 0, toquote: 0, withmgr: 0, quoted: 0, po: 0, lost: 0, last: null, open: 0 });
    }
    coList.push(...[...m2.values()].sort((a, b) => b.n - a.n || a.name.localeCompare(b.name)));
  }
  // "Filters on" is only for what was chosen from the tracker's own column menus (the links there remember what they set in `tf`); what is chosen in the metrics block is not listed here
  const tfSet = new Set((first(sp.tf) ?? "").split(";").filter(Boolean));
  const hdrOn = (k: string) => tfSet.has(`${k}|${many(sp[k]).join("+")}`);
  const chips: { label: string; off: string }[] = [
    ...(first(sp.t) === "1" ? many(sp.client).map((id) => ({ label: `Company: ${clientList.find((c) => String(c.id) === id)?.name ?? id}`, off: dash({ client: null, t: null }) })) : []),
    ...(first(sp.m) && first(sp.m) !== "open" && hdrOn("m") ? [{ label: `Status: ${first(sp.m) === "all" ? "all" : (statusOpts.find((o) => o.on)?.label ?? first(sp.m))}`, off: dash({ m: "open" }) }] : []),
    ...(hdrOn("step") ? (rf.step ?? []).map((t) => ({ label: `Step: ${t.replace(":", " = ")}`, off: dash({ step: (rf.step ?? []).filter((x) => x !== t).join(",") || null }) })) : []),
    ...(hdrOn("manager") ? rf.manager.map((id) => ({ label: id === "none" ? "Unassigned" : users.find((u) => String(u.id) === id)?.name ?? id, off: dash({ manager: null }) })) : []),
    ...(hdrOn("age") ? rf.age.map((k) => ({ label: AGE_BUCKETS.find((b) => b.k === k)?.l ?? k, off: dash({ age: null }) })) : []),
    ...(hdrOn("source") ? rf.source.map((i) => ({ label: i, off: dash({ source: null }) })) : []),
    ...(hdrOn("asg") ? rf.asg.map((i) => ({ label: i === "yes" ? "Assigned" : "Not assigned yet", off: dash({ asg: null }) })) : []),
  ];

  const pickedBase = m === "all" ? rows : m === "open" ? [...rows.filter((r) => (OPEN_STATES as string[]).includes(stateOf(r))), ...extraMgr] : m === "withmgr" ? [...rows.filter((r) => stateOf(r) === "withmgr"), ...extraMgr] : rows.filter((r) => stateOf(r) === m);
  // a roller typed in the top bar (name, coating, drawing or size such as 630x2900) narrows the tracker to the enquiries that have it
  const rqBound: unknown[] = [];
  const rqCond = rollerCondition(first(sp.rq) ?? "", "en.id", (v) => { rqBound.push(v); return `$${rqBound.length}`; });
  const rqHits = rqCond ? new Set((await query<{ id: number }>(`SELECT en.id FROM enquiries en WHERE ${rqCond}`, rqBound)).map((x) => x.id)) : null;
  const picked0 = rqHits ? pickedBase.filter((r) => rqHits.has(r.id)) : pickedBase;
  const rvParam = first(sp.rv); // review tracking: only the ones not yet reviewed / only the reviewed
  const picked1 = rvParam === "no" ? picked0.filter((r) => !r.reviewed) : rvParam === "yes" ? picked0.filter((r) => r.reviewed) : picked0;
  const pickedFl = first(sp.fl) === "1" ? picked1.filter((r) => flagsOf(r).length > 0) : picked1; // "Needs a look": only the enquiries the automatic checks flag
  const eqOnly = /^\d+$/.test(first(sp.eq) ?? "") ? parseInt(first(sp.eq)!, 10) : null;     // ?eq=ID: just that one enquiry's row (from the Pending strip)
  const picked = eqOnly ? pickedFl.filter((r) => r.id === eqOnly) : pickedFl;
  const needLook = rows.reduce((n, r) => n + (flagsOf(r).length ? 1 : 0), 0);
  // "Recent activity" (?view=activity): the transactions where something was done most recently (by the real time it was done), newest first; the default is by when the enquiry came in
  const act = first(sp.view) === "activity";
  const actAt = new Map<number, { at: string; action: string }>(act ? (await query<{ enquiry_id: number; at: string; action: string }>("SELECT DISTINCT ON (enquiry_id) enquiry_id, at::text AS at, action FROM activity ORDER BY enquiry_id, at DESC, id DESC")).map((x) => [x.enquiry_id, { at: x.at, action: x.action }] as const) : []);
  const kindsOf = (a: string): string[] => { const x = a.toLowerCase(); return /po linked/.test(x) ? ["po"] : /enquiry created/.test(x) ? ["enq"] : /proforma|filed as pi|\bpi\b.*recorded/.test(x) ? ["pi"] : /invoice/.test(x) ? ["inv"] : /\bpo\b/.test(x) ? ["po"] : /quotation/.test(x) ? ["q"] : /payment/.test(x) ? ["pay"] : /sales_manager_id/.test(x) ? ["mgr"] : ["co"]; };
  const hlk = (id: number, k: string) => (act && kindsOf(actAt.get(id)?.action ?? "").includes(k) ? "!bg-amber-200 ring-2 ring-inset ring-amber-500" : "");
  const actWhat = (a: string) => { const x = a.toLowerCase(); return /enquiry created/.test(x) ? "Enquiry created" : /po linked/.test(x) ? "PO linked to quotation" : /proforma|filed as pi/.test(x) ? "PI recorded" : /invoice/.test(x) ? "Invoice recorded" : /\bpo\b/.test(x) ? "PO recorded" : /filed as quotation/.test(x) ? "Quotation filed" : /filed as payment/.test(x) ? "Payment filed" : /sales_manager_id/.test(x) ? "Sales manager changed" : /edited/.test(x) ? "Details edited" : a.split(/[:(]/)[0].trim().slice(0, 40); };
  const actWhen = (iso: string) => new Date(iso).toLocaleString("en-IN", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", hour12: false, timeZone: "Asia/Kolkata" });
  // what the app did from the person's Gmail labels in the last 48 hours (an enquiry created, a quotation recorded, mails filed): shown at the top so an action is never invisible
  const doneFromGmail = (false as boolean)   // no pinning: the tracker is plainly newest first (the dashboard opens on this month, so a new enquiry is at the top)
    ? await query<{ id: number; company: string; action: string; detail: string | null; at: string }>(
        `SELECT DISTINCT ON (x.id) x.id, x.company, x.action, x.detail, x.at FROM (
           SELECT a.enquiry_id AS id, c.name AS company, a.action, a.detail, a.at::text AS at
           FROM activity a JOIN enquiries e ON e.id=a.enquiry_id AND e.duplicate_of IS NULL JOIN clients c ON c.id=e.client_id
           WHERE a.at > now() - interval '48 hours' AND (a.action ILIKE '%approved from Gmail%' OR a.action ILIKE 'Enquiry created%' OR a.action ILIKE 'Enquiry recorded%' OR a.action ILIKE 'Second enquiry%' OR a.action ILIKE 'Records merged%')
           UNION ALL
           -- every enquiry logged in the last 48 hours, however it was made: it always comes first
           SELECT e.id, c.name, 'New enquiry', NULL, e.created_at::text
           FROM enquiries e JOIN clients c ON c.id=e.client_id
           WHERE e.duplicate_of IS NULL AND e.created_at > now() - interval '48 hours' AND e.source NOT IN ('Tally','Invoice (Credflow)')
         ) x ORDER BY x.id, x.at DESC`).catch(() => [])
    : [];
  doneFromGmail.sort((x, y) => y.at.localeCompare(x.at));
  const ordered0 = act
    ? picked.filter((r) => actAt.has(r.id)).sort((a, b) => actAt.get(b.id)!.at.localeCompare(actAt.get(a.id)!.at))
    : [...picked].sort(first(sp.sort) === "old" ? (a, b) => keyDate(a, true).localeCompare(keyDate(b, true)) : (a, b) => keyDate(b, false).localeCompare(keyDate(a, false)));
  // the rows the app has just acted on from the person's Gmail labels (an enquiry created, a quotation recorded, mails filed) come first, newest action first; an explicit "oldest first" sort is left alone
  const pinRank = new Map(doneFromGmail.map((x, n) => [x.id, n] as const));
  const ordered1 = act || first(sp.sort) === "old" || !pinRank.size ? ordered0 : [...ordered0.filter((r) => pinRank.has(r.id)).sort((a, b) => pinRank.get(a.id)! - pinRank.get(b.id)!), ...ordered0.filter((r) => !pinRank.has(r.id))];
  // an enquiry added to the app in the last 2 days (made on the Enquiry page, from a mail, by upload) shows at the top, newest first, whatever date the enquiry itself carries (a mail forwarded from the client keeps the client's own earlier date); after that, the usual order
  const freshAt = act || first(sp.sort) === "old" ? new Map<number, string>() : new Map((await query<{ id: number; t: string }>("SELECT id, created_at::text AS t FROM enquiries WHERE created_at > now() - interval '2 days' AND duplicate_of IS NULL").catch(() => [])).map((x) => [x.id, x.t] as const));
  const ordered = !freshAt.size ? ordered1 : [...ordered1.filter((r) => pinRank.has(r.id)), ...ordered1.filter((r) => freshAt.has(r.id) && !pinRank.has(r.id)).sort((a, b) => freshAt.get(b.id)!.localeCompare(freshAt.get(a.id)!)), ...ordered1.filter((r) => !pinRank.has(r.id) && !freshAt.has(r.id))];
  const limit = act ? 30 : Math.min(Math.max(parseInt(first(sp.n) ?? "", 10) || LIMIT, LIMIT), 600);
  const shownLite = ordered.slice(0, limit);
  const detail = new Map((await enquiryDetail(shownLite.map((r) => r.id))).map((r) => [r.id, r]));
  // the company page's recent updates: full details for just those enquiries
  const feedLite = co ? rows.slice(0, 40) : [];
  const extra = new Map((await enquiryDetail(feedLite.map((r) => r.id))).map((r) => [r.id, r]));
  const shown = shownLite.map((r) => detail.get(r.id) ?? r);
  // costing made / approved for these rows (shown inside the Quotation column)
  const costMap = new Map((await query<{ id: number; n: number; ok: number }>("SELECT enquiry_id AS id, count(*)::int AS n, count(*) FILTER (WHERE status='approved')::int AS ok FROM enquiry_costings WHERE enquiry_id = ANY($1::int[]) GROUP BY 1", [shown.map((r) => r.id)]).catch(() => [])).map((x) => [x.id, x] as const));
  // which of our mailboxes each enquiry mail came to (to / cc), for the Received column
  const mids = [...shown.map((r) => r.mail_in), ...shown.flatMap((r) => r.pos_all.map((x) => x.mail))].filter((x): x is string => !!x);
  const routes = new Map((mids.length ? await query<{ gmail_msg_id: string; to_addr: string | null; cc_addr: string | null; mailbox: string | null; arrived_to: string | null; thread_hex: string | null }>(
    "SELECT gmail_msg_id, to_addr, cc_addr, mailbox, arrived_to, thread_hex FROM emails WHERE gmail_msg_id = ANY($1::text[])", [mids]) : []).map((x) => [x.gmail_msg_id, x]));

  const trails = await trailFor(shown.map((r) => r.id)); // where each part of each shown enquiry came from
  const f: Filters = { from: period.from, to: period.to, location: rf.location, market: rf.market, industry: rf.industry, type: rf.type, jw: rf.jw, manager: rf.manager, client: rf.client, tally: [mode], bucket: rf.bucket };
  const risk = await valueAtStake(f);
  const labelBits = [mode === "in" ? "Existing clients" : mode === "out" ? "New leads" : "All enquiries", ...rf.bucket, ...rf.type.map(typeLabel), ...rf.jw, ...rf.location, ...rf.market, ...rf.industry,
    ...rf.manager.map((id) => users.find((u) => String(u.id) === id)?.name ?? id)];

  // ---- filters in the header row: each column's menu narrows the tracker (the link toggles it)
  type HOpt = { l: string; href: string; on: boolean; def?: boolean };
  const HF = ({ label, opts }: { label: string; opts: HOpt[] }) => {
    const active = opts.some((o) => o.on && !o.def);
    return (
      <details className="relative ml-1 inline-block align-middle">
        <summary title={`Filter by ${label}`} className={`cursor-pointer list-none rounded px-1 text-[10px] leading-4 [&::-webkit-details-marker]:hidden ${active ? "font-black text-red-600 hover:bg-red-100" : "text-stone-700 hover:bg-red-100"}`}>▾</summary>
        <div className="absolute left-0 top-5 z-40 w-52 rounded-lg border border-stone-300 bg-white py-1 text-[11px] font-normal normal-case tracking-normal shadow-xl">
          {opts.map((o) => <Link key={o.l} href={o.href} scroll={false} className={`block px-2.5 py-1 ${o.on ? "bg-red-50 font-bold text-red-700" : "text-stone-800 hover:bg-stone-100"}`}>{o.on ? "✓ " : ""}{o.l}</Link>)}
          {active ? <Link href={o_clear(opts)} scroll={false} className="block border-t border-stone-100 px-2.5 py-1 text-stone-500 hover:text-red-700">Clear this filter</Link> : null}
        </div>
      </details>
    );
  };
  const o_clear = (opts: HOpt[]) => opts.find((o) => o.on && !o.def)?.href ?? "/";
  const stepOn = (g: string, v: string) => rf.step?.includes(`${g}:${v}`) ?? false;
  const stepHref = (g: string, v: string) => {
    const cur = (rf.step ?? []).filter((t) => !t.startsWith(`${g}:`));
    if (!stepOn(g, v)) cur.push(`${g}:${v}`);
    return dash({ step: cur.length ? cur.join(",") : null });
  };
  const stepOpts = (g: string, list: [string, string][]): HOpt[] => list.map(([v, l]) => ({ l, href: stepHref(g, v), on: stepOn(g, v) }));
  const srcSeen = [...new Set(all.map((r) => srcKey(r.source)))].filter(Boolean).sort();
  const HFS = {
    status: [{ l: "Open (not yet ordered / lost)", href: dash({ m: null }), on: m === "open", def: true }, { l: "All", href: dash({ m: "all" }), on: m === "all" }, ...STATES.map((st) => ({ l: J_LABEL[st], href: dash({ m: st }), on: m === st }))] as HOpt[],
    manager: [...users.map((u) => ({ l: u.name, href: pick1("manager", String(u.id), rf.manager), on: rf.manager.includes(String(u.id)) })), { l: "Not assigned", href: pick1("manager", "none", rf.manager), on: rf.manager.includes("none") }] as HOpt[],
    received: AGE_BUCKETS.map((b) => ({ l: `Waiting ${b.l}`, href: pick1("age", b.k, rf.age), on: rf.age.includes(b.k) })) as HOpt[],
    assigned: [{ l: "Assigned", href: pick1("asg", "yes", rf.asg), on: rf.asg.includes("yes") }, { l: "Not assigned", href: pick1("asg", "no", rf.asg), on: rf.asg.includes("no") }] as HOpt[],
    source: srcSeen.map((k) => ({ l: k, href: pick1("source", k, rf.source), on: rf.source.includes(k) })) as HOpt[],
    quotes: stepOpts("quote", [["none", "No quotation yet"], ["mgr", "Made, with manager"], ["sent", "Sent to client"], ["rev", "Has a revision"]]),
    challan: stepOpts("challan", [["yes", "Challan received"], ["no", "No challan"]]),
    po: stepOpts("po", [["yes", "PO received"], ["no", "No PO"]]),
    pi: stepOpts("pi", [["yes", "PI made"], ["no", "No PI"]]),
  };
  // each menu link also records (in `tf`) which filter it set, so "Filters on" shows only column-menu filters
  const tagHdr = (href: string, keys: string[]) => {
    const u = new URL(href, "http://x");
    const cur = (u.searchParams.get("tf") ?? "").split(";").filter((e) => e && !keys.includes(e.split("|")[0]));
    for (const k of keys) { const v = u.searchParams.getAll(k).join("+"); if (v) cur.push(`${k}|${v}`); }
    if (cur.length) u.searchParams.set("tf", cur.join(";")); else u.searchParams.delete("tf");
    return `${u.pathname}${u.search}`;
  };
  const HKEY: Record<string, string[]> = { status: ["m"], manager: ["manager"], received: ["age"], assigned: ["asg"], source: ["source"], quotes: ["step"], challan: ["step"], po: ["step"], pi: ["step"] };
  for (const k of Object.keys(HFS) as (keyof typeof HFS)[]) HFS[k] = HFS[k].map((o) => ({ ...o, href: tagHdr(o.href, HKEY[k]) }));

  const FR = ({ l, children }: { l: string; children: React.ReactNode }) => (<div className="grid grid-cols-[3.1rem_minmax(0,1fr)] gap-x-1 text-[11px] font-normal leading-snug text-black"><span className="font-medium text-stone-950">{l}</span><span className="min-w-0 break-words text-stone-950">{children}</span></div>);
  const Th = ({ children, right = false, slim = false, f, w = false, wc }: { children?: React.ReactNode; right?: boolean; slim?: boolean; f?: React.ReactNode; w?: boolean; wc?: string }) => (
    <th className={`sticky top-0 z-20 border-b border-red-200 bg-red-50 px-1.5 pb-2 pt-2 text-[10.5px] font-extrabold uppercase leading-tight tracking-wide text-stone-950 ${wc ?? (w ? "w-40 min-w-[10rem] max-w-[10rem]" : "")} ${slim ? "w-16 max-w-[4.5rem] text-left" : `whitespace-normal ${right ? "text-right" : "text-left"}`}`}>{children}{f}</th>
  );
  const Td = ({ children, right = false }: { children?: React.ReactNode; right?: boolean }) => (
    <div className={`whitespace-normal break-words px-1.5 pb-1 pt-1.5 text-[10.5px] text-stone-900 ${right ? "text-right tabular-nums" : ""}`}>{children}</div>
  );
  let periodEl: React.ReactNode = null;
  const dash0 = <span className="text-stone-400">—</span>;
  const NA0 = <span className="text-stone-950">NA</span>;
  const colSpanOf: Record<string, number> = { journey: 9, contact: 6, roll: 12, quote: 6, po: 4, pi: 5, disp: 4, bill: 6, status: 3 };
  const on = (k: string) => cols.has(k);

  const whenTxt = (iso: string) => new Date(iso).toLocaleString("en-IN", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", hour12: false, timeZone: "Asia/Kolkata" });
  return (
    <>
      {act && (<div className="mb-3 text-black"><h1 className="text-xl font-bold">Recent activity</h1><p className="text-sm">The 30 transactions where something was done most recently, newest first. <span className="rounded bg-amber-300 px-1.5 py-0.5 font-semibold">Highlighted</span> = where the last thing was done on that row.</p></div>)}
      {co && (<PageHead title="Dashboard" sub={`${companyCount(mode)} companies · ${rows.length} enquiries · ${period.label}`}
        right={<div className="flex flex-wrap items-center gap-2"><CompanySearch clients={clientList} /><QuoteSearch /><RollerSearch /><MailNow /><TallySync /></div>} />)}

      {!co && !act && !emb && (() => {
        const presets: [string, string][] = [["all", "All time"], ["m0", "This month"], ["m1", "Last month"], ["d15", "Last 15 days"], ["d30", "Last 30 days"], ["fy0", "This FY"]];
        const hrefs = Object.fromEntries(presets.map(([k]) => [k, dash({ period: k, pf: null, pt: null, months: null })]));
        const hidden = Object.entries(sp).filter(([k]) => !["period", "pf", "pt", "months"].includes(k)).flatMap(([k, v]) => (Array.isArray(v) ? v : v ? [v] : []).map((x) => [k, x] as [string, string]));
        const now = new Date();
        const monthList = Array.from({ length: 72 }, (_, i) => { const d = new Date(now.getFullYear(), now.getMonth() - i, 1); return { v: `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`, l: d.toLocaleDateString("en-GB", { month: "short", year: "numeric" }) }; });
        periodEl = <PeriodSelect label={period.label} presets={presets} hrefs={hrefs} hidden={hidden} months={months} monthList={monthList} pf={first(sp.pf) ?? ""} pt={first(sp.pt) ?? ""} />;
        return (
          <ViewTabs v="enq" title="Dashboard" sub={`${companyCount(mode)} companies · ${rows.length} enquiries · ${period.label}`}
            actions={<div className="flex flex-wrap items-center gap-2"><CompanySearch clients={clientList} /><QuoteSearch /><RollerSearch /><MailNow /><TallySync /></div>} />
        );
      })()}

      {co && (() => {
        const last = daysSince(co.last_order);
        const a0 = coAddr[0];
        const place = [a0?.city ?? null, a0?.state ?? null].filter(Boolean).join(", ") || (co.in_tally ? co.loc : null);
        const shortTitle = (t: string | null) => (t && t.length <= 40 ? t : null); // a job title is short; anything longer is mail text that landed there
        return (
          <div className="mb-3 rounded-xl border border-stone-300 bg-white px-4 py-3 shadow-[0_1px_2px_rgba(28,25,23,0.06)]">
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
              <span className="text-xl font-semibold text-stone-950">{co.name}</span>
              <span className={`rounded px-2 py-0.5 text-[11px] font-bold ${co.in_tally ? "bg-emerald-100 text-emerald-900" : "bg-sky-100 text-sky-900"}`}>{co.in_tally ? "CLIENT" : "LEAD"}</span>
              {place && <span className="text-[13px] text-stone-950">{place}</span>}
              <span className="ml-auto flex items-center gap-3 text-[12px]">
                <Link href={`/clients/${co.id}`} className="underline hover:text-red-700">Company page</Link>
                <Link href="/?v=cli&tally=all&period=l12" className="rounded-full bg-stone-900 px-2 py-0.5 font-medium text-white hover:bg-red-700">← All clients</Link>
              </span>
            </div>
            <div className="mt-2 flex flex-wrap gap-x-10 gap-y-1">
              {[
                ["Enquiries", co.enq], ["Open now", co.open_enq],
                ["Orders, 12 months", co.value_12m ? inrShort(co.value_12m) : "—"],
                ["Last order", last === null ? "never" : last === 0 ? "today" : last < 31 ? `${last} days ago` : last < 365 ? `${Math.round(last / 30.4)} months ago` : (() => { let y = Math.floor(last / 365.25), m = Math.round((last - y * 365.25) / 30.4); if (m >= 12) { y += 1; m = 0; } return `${y} year${y > 1 ? "s" : ""}${m ? ` ${m} month${m > 1 ? "s" : ""}` : ""} ago`; })()],
              ].map(([k, v]) => (
                <div key={String(k)}><div className="text-[10px] font-semibold uppercase tracking-wide text-stone-950">{k}</div><div className="text-[16px] font-semibold tabular-nums text-stone-950">{String(v)}</div></div>
              ))}
            </div>
            <div className="mt-3 space-y-1 border-t border-stone-200 pt-2 text-[13px] text-stone-950">
              <div><span className="font-semibold">Sales manager</span> {co.managers ?? "not assigned"}</div>
              <div><span className="font-semibold">Address</span> {coAddr.length ? [a0.address, [a0.city, a0.state].filter(Boolean).join(", ")].filter(Boolean).join(", ") || "not saved" : "not saved"}{a0?.gst_no ? ` · GST ${a0.gst_no}` : ""}</div>
              <div>
                <span className="font-semibold">Contacts</span>{coContacts.length === 0 ? " none saved" : ""}
                {coContacts.map((c, i) => (
                  <div key={i} className="ml-3">
                    <span className="font-medium">{c.name ?? c.email ?? "—"}</span>{shortTitle(c.designation) ? ` (${shortTitle(c.designation)})` : ""}
                    {[c.phone, c.phone2].filter(Boolean).map((x, j) => <span key={"p" + j}> · <a href={`tel:${x}`} className="hover:text-red-700">{x}</a></span>)}
                    {[c.email, c.email2].filter(Boolean).map((x, j) => <span key={"e" + j}> · <a href={`mailto:${x}`} className="hover:text-red-700">{x}</a></span>)}
                  </div>
                ))}
              </div>
              <details className="pt-1">
                <summary className="cursor-pointer list-none font-semibold underline hover:text-red-700 [&::-webkit-details-marker]:hidden">+ Add or upload contacts and address</summary>
                <ContactUpload clientId={co.id} />
                <div className="mt-1 text-[12px]">To type one in by hand, open the <Link href={`/clients/${co.id}`} className="underline hover:text-red-700">Company page</Link>.</div>
              </details>
            </div>
          </div>
        );
      })()}

      {co && (() => {
        // recent updates on this company: each line opens that enquiry's journey
        const feed = feedLite.flatMap((l) => { const r = extra.get(l.id) ?? l; return eventsOf(r).slice(0, 6).map((ev) => ({ ...ev, r })); }).sort((x, y) => y.d.localeCompare(x.d) || y.k - x.k).slice(0, 30);
        return (
          <div className="mb-4 rounded-xl border border-stone-300 bg-white px-4 py-3 shadow-[0_1px_2px_rgba(28,25,23,0.06)]">
            <div className="mb-1 text-[15px] font-semibold text-stone-950">Recent updates</div>
            {feed.length === 0 ? <div className="text-[13px] text-stone-950">Nothing yet.</div> : (
              <div className="divide-y divide-stone-200">
                {feed.map((x, i) => (
                  <Link key={i} href={`/enquiries/${x.r.id}`} className="grid grid-cols-[5.5rem_minmax(0,1.3fr)_minmax(0,1.4fr)_9rem] items-center gap-3 py-1.5 text-[13px] text-stone-950 hover:bg-stone-50">
                    <span className="font-semibold">{short(x.d)}</span>
                    <span className="min-w-0 truncate font-medium">{x.t}</span>
                    <span className="min-w-0 truncate">{x.r.roll?.type ?? x.r.subject ?? "Enquiry"}</span>
                    <span className="text-right text-[12px] underline">{stageText(x.r)} · open journey →</span>
                  </Link>
                ))}
              </div>
            )}
          </div>
        );
      })()}

      {!act && !emb && !coView ? <OrdersStrip clientId={co?.id ?? null} /> : null}

      {!co && !act && !emb && (() => {
        const th ="min-w-[3.8rem] whitespace-normal px-2 py-1 text-right text-[9.5px] font-semibold uppercase leading-tight tracking-wide text-stone-500";
        const compAll = counts.tally.in + counts.tally.out;
        const lines: { k: "all" | "in" | "out"; label: string; comp: number; tone: string }[] = [
          { k: "all", label: "All", comp: compAll, tone: "text-stone-950" },
          { k: "in", label: "Existing clients", comp: counts.tally.in, tone: "text-emerald-800" },
          { k: "out", label: "New leads", comp: counts.tally.out, tone: "text-sky-800" },
        ];
        const cols2: { s: JState | "all"; label: string }[] = [{ s: "all", label: "Enquiries" }, { s: "toquote", label: "Quotation due" }, { s: "withmgr", label: "With manager" }, { s: "quoted", label: "Quotation sent" }, { s: "po", label: "PO received" }, { s: "lost", label: "Lost" }, { s: "dormant", label: "Dormant" }];
        return (
          <div className="mb-6 flex flex-wrap items-start gap-4 lg:flex-nowrap">
          <div className="w-fit min-w-0 max-w-full shrink rounded-xl border border-stone-300 bg-white shadow-[0_1px_2px_rgba(28,25,23,0.06)]">
            <div className="flex flex-wrap items-stretch gap-3 border-b border-stone-200 px-3 py-3">
              <div className="flex flex-col justify-between gap-2"><span className="text-[10px] font-bold uppercase tracking-wide text-stone-500">Time</span>{periodEl}
                <div className="flex flex-wrap items-center gap-1 text-[11px] text-black"><span className="font-semibold">By</span>
                  {([[null, "Enquiry"], ["quote", "Quotation"], ["po", "PO"], ["inv", "Invoice"], ["pay", "Payment"]] as [string | null, string][]).map(([k, l]) => <Link key={l} href={dash({ sb: k })} scroll={false} title={k ? `Show what had a ${l.toLowerCase()} dated in this time` : "Show the enquiries that came in this time"} className={`rounded-full border px-2 py-0.5 font-semibold ${(sb ?? null) === k ? "border-black bg-black text-white" : "border-stone-400 hover:bg-stone-100"}`}>{l}</Link>)}
                </div></div>
              <div className="rounded-lg border border-sky-300 border-t-4 border-t-sky-500 bg-sky-50/60 px-2.5 pb-2 pt-1.5">
                <div className="mb-1.5 text-[10px] font-bold uppercase tracking-wide text-sky-800">Company filters</div>
                <div className="flex gap-1.5"><FilterMenu compact label="Industry" opts={optsFor("industry")} /><FilterMenu compact label="Location" opts={locOpts} /><FilterMenu compact label="Domestic / export" opts={mktOpts} /></div>
              </div>
              <div className="rounded-lg border border-amber-300 border-t-4 border-t-amber-500 bg-amber-50/60 px-2.5 pb-2 pt-1.5">
                <div className="mb-1.5 text-[10px] font-bold uppercase tracking-wide text-amber-800">Enquiry filters</div>
                <div className="flex gap-1.5"><FilterMenu compact label="Work" opts={optsFor("work")} /><FilterMenu compact label="Sales manager" opts={optsFor("manager")} /><FilterMenu compact label="Source" opts={srcOpts} /><FilterMenu compact label="Waiting" opts={optsFor("age")} /></div>
              </div>
              <Link href="/?period=all&tally=all&m=all" scroll={false} className="self-end pb-1 text-[11px] font-semibold text-stone-500 underline hover:text-red-700">Clear all</Link>
            </div>
            <table className="w-auto text-[13px]">
              <thead>
                <tr>
                  <th className="min-w-[7.5rem]" />
                  <th className={`${th} border-t-4 border-t-sky-500 bg-sky-50/60 py-2 text-sky-800`}>Companies</th>
                  {cols2.map((c, ci) => <th key={c.s} className={`${th} border-t-4 border-t-amber-500 bg-amber-50/60 py-2 text-amber-800 ${ci === 0 ? "border-l border-l-stone-300" : ""}`}>{c.label}</th>)}
                </tr>
              </thead>
              <tbody>
                {lines.map((l) => (
                  <tr key={l.k} className={`border-t border-stone-200 ${mode === l.k ? "bg-stone-50" : ""}`}>
                    <td className="whitespace-nowrap px-3 py-1.5"><Link href={dash({ tally: l.k, m: "all", view: null })} scroll={false} className={`font-semibold hover:text-red-700 ${l.tone}`}>{l.label}</Link></td>
                    <td className="bg-sky-50/30 px-3 py-1.5 text-right tabular-nums"><Link href={dash({ tally: l.k, view: "co" })} scroll={false} className={`rounded px-1.5 py-0.5 font-semibold hover:text-red-700 ${coView && mode === l.k ? "bg-stone-900 text-white hover:text-white" : "text-stone-950"}`}>{l.comp.toLocaleString("en-IN")}</Link></td>
                    {cols2.map((c, ci) => <td key={c.s} className={`px-3 py-1.5 text-right tabular-nums ${ci === 0 ? "border-l border-stone-300" : ""}`}><Link href={dash({ tally: l.k, m: c.s, view: null })} scroll={false} className={`rounded px-1.5 py-0.5 font-semibold hover:text-red-700 ${!coView && mode === l.k && m === c.s ? "bg-stone-900 text-white hover:text-white" : "text-stone-950"}`}>{cell(l.k, c.s).toLocaleString("en-IN")}</Link></td>)}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="flex w-full shrink-0 flex-col items-stretch gap-3 pt-2 lg:w-[16rem]"><CompanySearch clients={clientList} big /><QuoteSearch big /><RollerSearch big /><div><MailNow /></div><div><TallySync /></div></div>
          </div>
        );
      })()}

      {coView && (
        <div className="mt-2">
          <Card>
            <div className="mb-2 flex flex-wrap items-center gap-2 text-[12px]">
              <b className="text-[14px] text-stone-950">{coList.length.toLocaleString("en-IN")} {mode === "in" ? "existing clients" : mode === "out" ? "new leads" : "companies"}</b>
              <Link href={dash({ view: null })} scroll={false} className="rounded-full border border-stone-300 px-2.5 py-0.5 font-medium text-stone-800 hover:border-stone-600">Show the enquiry tracker</Link>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full border-collapse text-[12px]">
                <thead><tr>{["Company", "Industry", "Location · market", "Sales manager", "Enquiries", "Quotation due", "With manager", "Quotation sent", "PO received", "Lost", "Last enquiry", "Open value"].map((h, i) => <th key={h} className={`whitespace-nowrap px-2 pb-1.5 text-[9.5px] font-semibold uppercase tracking-wide text-stone-600 ${i >= 4 && i !== 10 ? "text-right" : "text-left"}`}>{h}</th>)}</tr></thead>
                <tbody>
                  {coList.slice(0, 400).map((c) => (
                    <tr key={c.id} className="border-t border-stone-200 hover:bg-stone-50">
                      <td className="px-2 py-1.5"><Link href={`/clients/${c.id}`} className="font-semibold text-stone-950 hover:text-red-700">{c.name}</Link><span className={`ml-1.5 rounded px-1 text-[9px] font-bold ${c.in_tally ? "bg-emerald-100 text-emerald-900" : "bg-sky-100 text-sky-900"}`}>{c.in_tally ? "CLIENT" : "LEAD"}</span></td>
                      <td className="px-2 py-1.5 text-stone-700">{c.industry ?? "—"}</td>
                      <td className="px-2 py-1.5 text-stone-700">{[c.loc, c.mkt].filter(Boolean).join(" · ") || "—"}</td>
                      <td className="px-2 py-1.5 text-stone-700">{[...c.mgrs.keys()].join(", ") || "—"}</td>
                      <td className="px-2 py-1.5 text-right tabular-nums">{c.n ? <Link href={dash({ view: null, client: String(c.id), m: "all" })} scroll={false} className="font-semibold text-stone-950 hover:text-red-700">{c.n}</Link> : <span className="text-stone-400">0</span>}</td>
                      {[c.toquote, c.withmgr, c.quoted, c.po, c.lost].map((x, i) => <td key={i} className={`px-2 py-1.5 text-right tabular-nums ${x ? "" : "text-stone-300"}`}>{x}</td>)}
                      <td className="whitespace-nowrap px-2 py-1.5 text-stone-700">{c.last ? short(c.last) : "—"}</td>
                      <td className="px-2 py-1.5 text-right tabular-nums">{c.open ? inrShort(c.open) : <span className="text-stone-300">—</span>}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {coList.length > 400 && <div className="pt-2 text-[11px] text-stone-500">Showing the first 400 of {coList.length}. Narrow it with the filters above.</div>}
            </div>
          </Card>
        </div>
      )}

      {/* the tracker */}
      {!coView && (
      <div className="mt-2">
        <Card>
          {!act && !emb && (() => {
            const by = new Map<number, { name: string; n: number }>();
            for (const r of picked) { const x = by.get(r.client_id) ?? { name: r.company, n: 0 }; x.n++; by.set(r.client_id, x); }
            const list = [...by.entries()].sort((a, b) => b[1].n - a[1].n || a[1].name.localeCompare(b[1].name));
            return (
              <details className="mb-2 rounded-lg bg-stone-50 px-3 py-1.5 text-[12px] text-stone-800">
                <summary className="cursor-pointer font-semibold">{picked.length} enquir{picked.length === 1 ? "y" : "ies"} from {list.length} compan{list.length === 1 ? "y" : "ies"}<span className="ml-3 font-normal text-stone-600"><b className="text-stone-900">{inrShort(sumValue(picked, bench).v)}</b> {m === "po" ? "ordered / billed" : "prospect value"}</span></summary>
                <div className="mt-1.5 flex flex-wrap gap-1.5">
                  {list.map(([id, x]) => (
                    <Link key={id} href={dash({ client: String(id) })} scroll={false}
                      className="rounded-full border border-stone-300 bg-white px-2 py-0.5 hover:border-stone-600">{x.name}{x.n > 1 ? <b className="ml-1 text-stone-600">×{x.n}</b> : null}</Link>
                  ))}
                </div>
              </details>
            );
          })()}

      {oneCompany && !act && !emb ? (() => {
        // a company is picked: two quick controls, the kind of order and the roller name (nothing else is added to the page)
        const href = (set: Record<string, string | null>) => { const u = new URLSearchParams(); for (const [k, v] of Object.entries(sp)) { if (k in set) continue; for (const x of many(v)) u.append(k, x); } for (const [k, v] of Object.entries(set)) if (v) u.set(k, v); return "/?" + u.toString(); };
        const kinds = [["new_roll", "New roll"], ["jobwork", "Jobwork"]] as const;
        const kindN = (k: string) => all.filter((r) => passes(r, rf, "type") && r.typ === k).length;
        const rollN = new Map<string, number>();
        for (const r of all) if (passes(r, rf, "roll")) for (const t of r.roll_types ?? []) rollN.set(t, (rollN.get(t) ?? 0) + 1);
        const rolls = [...rollN.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
        const curType = rf.type.length === 1 ? rf.type[0] : "", curRoll = rf.roll?.length === 1 ? rf.roll[0] : "";
        if (!rolls.length && !kinds.some(([k]) => kindN(k))) return null;
        const pill = (on: boolean) => `rounded-full border px-3 py-1 text-[12px] font-semibold ${on ? "border-black bg-black text-white" : "border-stone-400 bg-white text-stone-900 hover:border-black"}`;
        return (
          <div className="mb-2 flex flex-wrap items-center gap-1.5">
            <Link href={href({ type: null })} scroll={false} className={pill(!curType)}>All orders</Link>
            {kinds.map(([k, l]) => <Link key={k} href={href({ type: curType === k ? null : k })} scroll={false} className={pill(curType === k)}>{l} <span className="opacity-70">{kindN(k)}</span></Link>)}
            {rolls.length > 1 || curRoll ? <span className="ml-2"><RollSelect value={curRoll} options={[{ v: "", label: "All rolls", href: href({ roll: null }) }, ...rolls.map(([t, n]) => ({ v: t, label: `${t} (${n})`, href: href({ roll: t }) }))]} /></span> : null}
          </div>
        );
      })() : null}

      {chips.length > 0 && !emb && (
        <div className="mb-2 flex flex-wrap items-center gap-2 rounded-lg border-2 border-black bg-amber-100 px-3 py-2 text-[13px] text-black">
          <span className="font-bold">Filters on:</span>
          {chips.map((c, i) => (
            <Link key={i} href={c.off} scroll={false} title="Click to switch this filter off" className="rounded-full bg-black px-2.5 py-0.5 font-semibold text-white hover:bg-red-700">{c.label} ✕</Link>
          ))}
          <Link href="/?period=m0&tally=all&m=all" className="ml-1 rounded-lg border border-black bg-white px-2.5 py-0.5 font-bold text-black hover:bg-red-100">Clear all filters</Link>
        </div>
      )}

          <div className={`mb-2 flex flex-wrap items-center gap-1.5 ${act ? "hidden" : ""}`}>
            <span className="mr-1 text-[10px] font-bold uppercase tracking-[0.08em] text-stone-700">Columns</span>
            {GROUPS.map((g) => (
              <Link key={g.k} href={toggleCol(g.k)} scroll={false}
                className={`rounded-full border px-2 py-0.5 text-[11px] font-medium ${on(g.k) ? "border-stone-900 bg-stone-900 text-white" : "border-stone-300 text-stone-800 hover:border-stone-600"}`}>{g.label}</Link>
            ))}
            <Link href={dash({ cols: GROUPS.map((g) => g.k).join(",") })} scroll={false} className="ml-1 text-[9.5px] text-stone-500 underline hover:text-stone-900">select all</Link>
            <Link href={dash({ cols: "journey" })} scroll={false} className="text-[9.5px] text-stone-500 underline hover:text-stone-900">clear</Link>
            <ResetWidths />
          </div>
          <div className="max-h-[calc(100vh-3.5rem)] overflow-auto">
            <ColResize tableId="tracker-table" />
            <AutoCloseMenus />
            <table id="tracker-table" className="w-max min-w-full border-separate border-spacing-0">
              <thead>
                <tr>
                  <th className="sticky left-0 top-0 z-30 min-w-[14rem] border-b border-red-200 bg-red-50 px-2 pb-2 pt-2 text-left text-[10.5px] font-extrabold uppercase tracking-wide text-stone-950">Company<CompanyColumnFilter clients={clientList} /></th>
                  <Th f={<HF label="stage" opts={HFS.status} />}>Stage</Th><Th f={<HF label="sales manager" opts={HFS.manager} />}>Sales manager</Th>
                  {on("journey") && <><Th wc="w-64 min-w-[16rem] max-w-[16rem]" f={<><HF label="how long waiting" opts={HFS.received} /><HF label="source" opts={HFS.source} /></>}>Enquiry</Th><Th wc="w-[16.5rem] min-w-[16.5rem] max-w-[16.5rem]" f={<HF label="quotations" opts={HFS.quotes} />}>Quotations</Th><Th wc="w-56 min-w-[14rem] max-w-[14rem]" f={<HF label="challan" opts={HFS.challan} />}>Challan received</Th><Th wc="w-56 min-w-[14rem] max-w-[14rem]" f={<HF label="PO" opts={HFS.po} />}>PO received</Th><Th w f={<HF label="PI" opts={HFS.pi} />}>PI</Th><Th w>Dispatch</Th><Th w>Invoice</Th><Th w>Payment received</Th><Th slim>Client enquiry ref</Th></>}
                  {on("contact") && <><Th>Source</Th><Th>Enquiry mail</Th><Th>Contact</Th><Th>Designation</Th><Th>Email</Th><Th>Phone</Th></>}
                  {on("roll") && <><Th>Roll</Th><Th>Section</Th><Th>Coating</Th><Th right>Qty</Th><Th right>Dia</Th><Th right>FL</Th><Th right>Shell OD</Th><Th right>Shell thk</Th><Th right>Shaft OD</Th><Th>Bearing</Th><Th>Material</Th><Th>Drawing</Th></>}
                  {on("quote") && <><Th>Quote no.</Th><Th>Date</Th><Th>PDF</Th><Th>Sent</Th><Th>Sent mail</Th><Th right>Value</Th></>}
                  {on("po") && <><Th>PO no.</Th><Th>Date</Th><Th right>Value</Th><Th>File</Th></>}
                  {on("pi") && <><Th>PI no.</Th><Th>Date</Th><Th right>Amount</Th><Th right>Advance</Th><Th>File</Th></>}
                  {on("disp") && <><Th>Job card</Th><Th>Challan in</Th><Th>Dispatch</Th><Th>Mail</Th></>}
                  {on("bill") && <><Th>Invoice</Th><Th>Date</Th><Th right>Amount</Th><Th>File</Th><Th>Paid on</Th><Th right>Received</Th></>}
                  {on("status") && <><Th>Follow-up</Th><Th>Lost reason</Th><Th>Remarks</Th></>}
                </tr>
              </thead>
              <tbody>
                {shown.map((r, rowNo) => {
                  const q = r.quote;
                  const bd = "border-t border-stone-200 align-top";
                  // what is on record, and what is missing although a later step shows it happened
                  const hasQ = r.quotes_all.length > 0 || r.has_quote, hasPO = r.pos_all.length > 0, hasPI = r.pis_all.length > 0, hasInv = r.invs_all.length > 0, hasPay = r.pays_all.length > 0;
                  const hasDisp = r.disp.length > 0 || r.disp_mail.length > 0 || r.jobs.length > 0;
                  const missQ = !hasQ && !r.noenq && (hasPO || hasPI || hasInv || hasPay || hasDisp);
                  const missPO = !hasPO && (hasPI || hasInv || hasPay || hasDisp);
                  const missPI = !hasPI && (hasInv || hasPay);
                  const missDisp = !hasDisp && hasInv;
                  const missInv = !hasInv && (hasPay || r.disp.length > 0);
                  const unpaid = hasInv && !hasPay;
                  const pendingTotal = r.invs_all.reduce((a, x) => a + (x.pending ?? 0), 0);
                  const sum = (a: (number | null)[]) => a.reduce<number>((t, x) => t + (x ?? 0), 0);
                  const adv = sum(r.pis_all.map((x) => x.adv));
                  const rl = r.rolls_all[0];
                  const qHref = (x: { id: number; pdf: string | null; value: number | null }) => docHref(x.pdf) ?? (x.value ? `/quotes/${x.id}/pdf` : null);
                  const lastQ = r.quotes_all[r.quotes_all.length - 1];
                  const nz = (v: number | null | undefined) => (v != null && v !== 0 ? String(v) : null);
                  // the quotation journey: first quotation, then each revision
                  const byRev = (n: number) => [...r.quotes_all].reverse().find((x) => x.rev === n);
                  const q0 = byRev(0) ?? r.quotes_all[0], q1 = byRev(1);
                  const revs2 = r.quotes_all.filter((x) => x.rev >= 2), q2 = revs2[revs2.length - 1];
                  const moreRev = Math.max(0, revs2.length - 1);
                  const po0 = r.pos_all[0], pi0 = [...r.pis_all].filter((x) => x.no === r.pis_all[0]?.no).pop(), inv0 = r.invs_all[0], pay0 = r.pays_all[0];
                  const dsp = r.disp[0]?.date ?? r.disp_mail[0]?.date ?? null;
                  // the row's timeline: one point per step, green once done
                  const job0 = r.jobs.find((x) => x.challan_in_no);
                  const hasOrder = hasPO || !!job0;
                  const piSent = r.pis_all.some((x) => x.sent_via || x.mailed);
                  const paidDone = hasPay || (hasInv && r.invs_all.every((x) => x.tally) && pendingTotal === 0);
                  const qs = (x: { sent_at: string | null } | undefined): DotState => (x ? (x.sent_at ? "done" : "mid") : "skip");
                  const anyQSent = r.quotes_all.some((x) => x.sent_at), anyQ = r.quotes_all.length > 0;
                  const jw = r.typ === "jobwork";
                  const tlSteps: { k: string; s: DotState }[] = [
                    { k: "Enquiry", s: "done" },
                    { k: "Quotations", s: anyQSent ? "done" : anyQ ? "mid" : missQ ? "gap" : "todo" },
                    { k: "Challan received", s: job0 ? "done" : jw ? "todo" : "skip" },
                    { k: "PO received", s: hasPO ? "done" : jw ? (job0 ? "skip" : "todo") : missPO ? "gap" : "todo" },
                    { k: "PI", s: piSent ? "done" : hasPI ? "mid" : missPI ? "gap" : "todo" },
                    { k: "Dispatch", s: dsp ? "done" : missDisp ? "gap" : "todo" }, { k: "Invoice", s: hasInv ? "done" : missInv ? "gap" : "todo" },
                    { k: "Paid", s: paidDone ? "done" : unpaid ? "mid" : "todo" },
                  ];
                  const lastDone = tlSteps.reduce((a, x, i) => (x.s === "done" ? i : a), 0);
                  let tli = 0;
                  const dot = () => { const i = tli++; return <Dot s={tlSteps[i].s} left={i <= lastDone} right={i < lastDone} label={tlSteps[i].k} />; };
                  const qCell = (x: { id: number; rev: number; sent_at: string | null; date: string | null; handed: string | null; via: string | null; mail: string | null } | undefined, more = 0) => x ? (
                    <Stamp stack date={x.sent_at ? short(x.sent_at) : x.handed ? short(x.handed) : x.date ? short(x.date) : null}
                      note={<>{x.sent_at ? sentNote(x) : <span className="ml-1 text-[9.5px] text-amber-800">{x.handed ? "with manager" : "not sent"}</span>}{x.rev >= 3 ? <span className="ml-1 text-[9.5px] font-semibold text-stone-600">Rev {x.rev}</span> : null}{more ? <span className="ml-1 text-[9.5px] text-stone-500">+{more} earlier</span> : null}</>}>
                      <a href={`/quotes/${x.id}/pdf`} target="_blank" rel="noreferrer" title="Opens the quotation PDF (the exact PDF if it was made outside the app)" className={OPEN_BTN}>Open quotation</a>
                      {x.sent_at ? <Mail mid={x.mail} label="Mail sent" btn /> : null}
                      {x.rev > 0 ? <Link href={`/quotes/${x.id}/changes`} title="What was added, removed or changed compared with the previous version" className={OPEN_BTN}>What changed</Link> : null}
                      {x.rev > 0 && !x.sent_at ? (
                        <details className="relative inline-block">
                          <summary className={`${OPEN_BTN} cursor-pointer list-none [&::-webkit-details-marker]:hidden`}>Delete</summary>
                          <form action={deleteUnsentRevision} className="absolute left-0 top-6 z-30 w-64 whitespace-normal rounded-lg border border-red-300 bg-white p-2.5 text-[11px] shadow-xl">
                            <input type="hidden" name="id" value={x.id} />
                            <div className="mb-1.5 text-stone-800">Delete Revision {x.rev}? It was never sent. The version before it becomes the live one again.</div>
                            <button className="rounded bg-red-600 px-2 py-1 font-semibold text-white hover:bg-red-700">Yes, delete it</button>
                          </form>
                        </details>
                      ) : null}
                      {lastQ?.id === x.id ? <Link href={`/enquiries/${r.id}/quote?revise=${x.id}`} title={x.sent_at ? "Make a corrected version of this quotation" : "Not sent to the client yet: this makes the next revision and keeps this one on file. To change this one in place, use open."} className={OPEN_BTN}>Revise</Link> : null}
                    </Stamp>) : null;
                  const sentNote = (x: { via: string | null }) => (x.via ? <span className="ml-1 text-stone-500">{VIA[x.via] ?? x.via}</span> : null);
                  return (
                    <tr key={r.id} className="group hover:bg-stone-50">
                      <td className={`sticky left-0 z-10 ${bd} bg-white px-2 pb-1.5 pt-1.5 group-hover:bg-stone-50 ${hlk(r.id, "co")}`}>
                        <div className="mb-0.5 text-[11px] font-extrabold text-stone-950" title="Row number in this list">#{rowNo + 1} <span className="font-medium text-stone-500">of {picked.length}</span></div>
                        <div className="grid grid-cols-[4.6rem_minmax(0,1fr)] items-center gap-x-2 gap-y-1 text-[11px] leading-tight">
                          <span className="font-medium text-stone-950">Company</span><span className="flex min-h-[20px] min-w-0 items-center text-stone-950"><Link className="block max-w-[10.5rem] truncate font-semibold hover:text-red-700" title="Show only this company's tracker" href={`/?client=${r.client_id}&period=all&tally=all&m=all&t=1`}>{r.company}</Link></span>
                          <span className="font-medium text-stone-950">Client</span><span className="flex min-h-[20px] min-w-0 items-center text-stone-950"><span className={`rounded px-1.5 py-0.5 text-[10px] font-bold ${r.in_tally ? "bg-emerald-100 text-emerald-900" : "bg-sky-100 text-sky-900"}`}>{r.in_tally ? "CLIENT" : "LEAD"}</span></span>
                          <span className="font-medium text-stone-950">Industry</span><span className="flex min-h-[20px] min-w-0 items-center text-stone-950"><EditCell id={r.id} field="industry" kind="select" value={r.industry ?? null} placeholder="pick industry" width="w-36" options={INDUSTRIES.map((x) => ({ v: x, l: x }))} /></span>
                          
                          <span className="font-medium text-stone-950">Work</span><span className="flex min-h-[20px] min-w-0 items-center text-stone-950"><EditCell id={r.id} field="enquiry_type" kind="select" value={r.wk === false ? null : r.typ} placeholder="NA" width="w-[4.6rem]" options={[{ v: "jobwork", l: "Jobwork" }, { v: "new_roll", l: "New roll" }]} /></span>
                          {r.typ === "jobwork" && r.wk !== false ? <><span className="font-medium text-stone-950">Job type</span><span className="flex min-h-[20px] min-w-0 items-center text-stone-950"><EditCell id={r.id} field="jobwork_types" kind="select" value={r.jw} placeholder="Job type: NA" width="w-44" options={[...JW_KINDS, ...(r.jw && !JW_KINDS.includes(r.jw) ? [r.jw] : [])].map((x) => ({ v: x, l: x }))} /></span></> : null}
                          <span className="font-medium text-stone-950">Roll</span><span className="flex min-h-[20px] min-w-0 items-center text-stone-950"><EditCell id={r.id} field="roll_type" value={r.roll?.type ?? null} placeholder="roll type" width="w-36" />{r.rolls_all.length > 1 ? <a href={`/enquiries/${r.id}#rollers`} className="ml-1 whitespace-nowrap font-semibold text-red-700 hover:underline">+{r.rolls_all.length - 1} more</a> : null}</span>
                        </div>
                        <div className="mt-2 flex flex-wrap items-center gap-x-2.5 gap-y-1.5 text-[10.5px]">
                          <Link href={`/clients/${r.client_id}`} title="Company page: address, contacts, health" className="font-semibold text-stone-950 underline decoration-stone-400 underline-offset-2 hover:text-red-700">company ↗</Link>
                          <Link href={`/enquiries/${r.id}`} title="Open this enquiry and its mails" className="font-semibold text-stone-950 underline decoration-stone-400 underline-offset-2 hover:text-red-700">enquiry ↗</Link>
                        </div>
                        <div className="mt-2"><ReviewedBox id={r.id} reviewed={r.reviewed} /></div>
                      </td>
                      <td className={bd}><Td><StatusPicker id={r.id} state={stateOf(r)} days={daysAgo(r.d)} lostReason={r.lost_reason} stage={stageDetail(r, stateOf(r))?.label ?? null} costing={(() => { const cm = costMap.get(r.id); return cm ? (cm.ok && cm.ok === cm.n ? "approved" : "made") : null; })()} /></Td></td>
                      <td className={`${bd} font-bold ${hlk(r.id, "mgr")}`}><Td><div className={r.mid === null ? "inline-block rounded bg-red-100 px-1 py-0.5 font-bold text-black" : "font-bold"}><EditCell id={r.id} field="sales_manager_id" kind="select" value={r.mid !== null ? String(r.mid) : null} placeholder="Unassigned" width="w-28" options={users.map((u) => ({ v: String(u.id), l: u.name }))} /></div>{r.mid !== null ? <div className="mt-0.5 text-[11.5px] font-normal"><EditCell id={r.id} field="second_manager_id" kind="select" value={r.mid2 != null ? String(r.mid2) : null} placeholder="+ second" width="w-28" options={users.filter((u) => u.id !== r.mid).map((u) => ({ v: String(u.id), l: u.name }))} /></div> : null}</Td></td>
                      {on("journey") && <>
                        <td className={`${bd} relative pb-[3.6rem] w-64 min-w-[16rem] max-w-[16rem] border-l border-stone-200 ${hlk(r.id, "enq")}`}>{dot()}<Td>
                          {(() => {
                            const seen = new Set<string>();
                            const ds: { id?: number; label: string; href: string; guess?: boolean }[] = [];
                            for (const x of r.rolls_all) { const h = x.drawing_link ? docHref(x.drawing_link) : null; if (h && !seen.has(h)) { seen.add(h); ds.push({ label: x.drawing_no ? `drawing ${x.drawing_no}` : "drawing", href: h }); } }
                            for (const x of r.enq_docs) { const h = docHref(x.url); if (h && !seen.has(h)) { seen.add(h); ds.push({ label: x.kind === "drawing" ? "drawing" : x.kind === "other" && x.name ? (x.name.length > 26 ? x.name.slice(0, 24) + "…" : x.name) : "file", href: h, guess: !!x.guess, id: x.id }); } }
                            const rt = r.mail_in ? routes.get(r.mail_in) : undefined;
                            const L = ({ k, children }: { k: string; children: React.ReactNode }) => <><span className="font-medium text-stone-950">{k}</span><span className="flex min-h-[20px] min-w-0 items-center whitespace-nowrap text-stone-950">{children}</span></>;
                            const NA = <span className="text-stone-950">NA</span>;
                            return (
                              <div className="grid grid-cols-[5.4rem_minmax(0,1fr)] items-center gap-x-2 gap-y-1 whitespace-nowrap text-[11px] leading-tight">
                                <L k="Date"><span className="flex min-w-0 flex-wrap items-baseline gap-x-1.5"><span className="shrink-0">{r.noenq && !r.quotes_all.length ? NA : <EditCell id={r.id} field="enquiry_date" kind="date" value={r.noenq ? (r.first_q ?? r.d) : r.d} display={(r.noenq ? (r.first_q ?? r.d) : r.d) ? short((r.noenq ? (r.first_q ?? r.d) : r.d) as string) : null} width="w-24" />}</span>{r.noenq && r.quotes_all.length ? <span className="text-[10px] font-medium text-stone-950">(from quotation)</span> : null}</span></L>
                                <L k="Source"><EditCell id={r.id} field="source" kind="select" value={r.noenq ? "No enquiry received (quote sent)" : (r.source ?? null)} placeholder="NA" width="w-28" className="text-[11px] !pl-0"
                                  options={[...new Set(["Email", "Verbal (told to sales manager)", "WhatsApp", "Phone call", "Visit / walk-in", "Reference", "Exhibition", "Website", "IndiaMART", "Other", "No enquiry received (quote sent)", ...(r.source && !r.noenq ? [r.source] : [])])].map((x) => ({ v: x, l: x }))} /></L>
                                <L k="Came to">{rt && !r.noenq ? <span className="block max-w-[10.5rem] truncate" title="Which of our mailboxes the enquiry came to">{routeLabel(rt.to_addr, rt.cc_addr, rt.mailbox, rt.arrived_to)}</span> : NA}</L>
                                <L k="Mail">{r.mail_in && !r.noenq ? (rt?.thread_hex ? <a href={`https://mail.google.com/mail/?authuser=marketing@ashokarolls.com#all/${rt.thread_hex}`} target="_blank" rel="noreferrer" title={r.mail_guess ? "Opens this mail in Gmail. It is linked to this enquiry only by a guess (same company): check it" : "Opens this mail in Gmail (marketing@)"} className={r.mail_guess ? "rounded bg-amber-100 px-1 text-amber-900 hover:underline" : "text-red-700 hover:underline"}>{r.mail_guess ? "? " : ""}view mail ↗</a> : <Mail mid={r.mail_in} label="view mail" />) : NA}</L>
                                <L k="In app"><Link href={`/enquiries/${r.id}`} className={SEE_LINK}>open</Link></L>
                                <L k="Files/drawing">{ds.length ? <span className="flex min-w-0 items-start whitespace-nowrap"><span className="flex min-w-0 flex-col">{ds.slice(0, 3).map((d, i) => <span key={i} className="flex items-center"><a href={d.href} target="_blank" rel="noreferrer" title={d.guess ? `${d.label} - came on a mail linked to this enquiry only by a guess (same company): check it` : d.label} className={`${SEE_LINK} block max-w-[8rem] truncate ${d.guess ? "!bg-amber-100 !text-amber-900" : ""}`}>{d.guess ? "? " : ""}{d.label}</a>{d.id ? <RemoveFile docId={d.id} enquiryId={r.id} name={d.label} /> : null}</span>)}{ds.length > 3 ? <More n={ds.length - 3} title="More files">{ds.slice(3).map((d, i) => <div key={i} className="flex items-center justify-between gap-2 border-t border-stone-100 py-1 first:border-0"><a href={d.href} target="_blank" rel="noreferrer" className={`${SEE_LINK} block max-w-[14rem] truncate`}>{d.label}</a>{d.id ? <RemoveFile docId={d.id} enquiryId={r.id} name={d.label} /> : null}</div>)}</More> : null}</span><AddFiles id={r.id} /></span> : <span className="flex items-center">{NA}<AddFiles id={r.id} /></span>}</L>
                              </div>
                            );
                          })()}
                        {trails.get(r.id) ? <div className="absolute inset-x-1.5 bottom-1.5 line-clamp-3 border-t border-stone-300 pt-1 text-[10px] font-normal leading-snug text-black"><b>Source:</b> {trails.get(r.id)!.cols.enq}</div> : null}</Td></td>
<td className={`${bd} relative pb-[9.6rem] w-[16.5rem] min-w-[16.5rem] max-w-[16.5rem] border-l border-stone-200 ${hlk(r.id, "q")}`}>{dot()}<Td>
                          <div className="space-y-2 whitespace-nowrap">
                            {r.quotes_all.map((x) => {
                              const unsent = !x.sent_at;
                              const dd = x.sent_at ?? x.handed ?? x.date;
                              return (
                                <div key={x.id} className={`leading-tight ${oldDate(dd)}`}>
                                  
                                  <div className="grid grid-cols-[6.2rem_minmax(0,1fr)] items-center gap-x-2 gap-y-1 whitespace-nowrap text-[11px] leading-tight">
                                    {([
                                      ["Quotation", <span key="q" className="flex flex-wrap items-baseline gap-x-1.5"><a href={`/quotes/${x.id}/pdf`} target="_blank" rel="noreferrer" title="Open the quotation PDF" className={`font-semibold ${SEE_LINK}`}>{shortQuoteNo(x.no)}</a><span className={`rounded px-1.5 text-[10px] font-semibold ${x.rev > 0 ? "bg-amber-100 text-amber-900" : "bg-stone-200 text-stone-900"}`}>{x.rev > 0 ? `Rev ${x.rev}` : "Original"}</span></span>],
                                      ["Sent to manager", <span key="m" className="text-stone-950">{x.handed ? short(x.handed) : "NA"}</span>],
                                      ["Sent to client", <span key="c" className="text-stone-950">{x.sent_at ? <>{short(x.sent_at)}{x.via ? ` · ${VIA[x.via] ?? x.via}` : ""}</> : "not sent"}</span>],
                                      ["Mail", x.sent_at && x.mail ? <Mail key="ml" mid={x.mail} label="view mail" /> : <span key="ml" className="text-stone-950">NA</span>],
                                      ["In app", <Link key="ia" href={`/quotes/${x.id}`} title="Open the quotation page in the app (send, approve, revise)" className={SEE_LINK}>open</Link>],
                                      ["Sheet", <QuoteSheet key="sh" id={x.id} url={x.sheet ?? null} note={x.note ?? null} compact />],
                                    ] as [string, React.ReactNode][]).map(([k, v]) => (
                                      <Fragment key={k}><span className="font-medium text-stone-950">{k}</span><span className="flex min-h-[20px] min-w-0 items-center whitespace-nowrap text-stone-950">{v}</span></Fragment>
                                    ))}
                                  </div>
                                  <div className="flex flex-wrap items-center gap-x-2 text-[10px]">
                                    {x.rev > 0 ? <Link href={`/quotes/${x.id}/changes`} className={SEE_LINK}>what changed</Link> : null}
                                    {x.rev > 0 && unsent ? (
                                      <details className="relative inline-block">
                                        <summary className="cursor-pointer list-none text-red-700 hover:underline [&::-webkit-details-marker]:hidden">delete</summary>
                                        <form action={deleteUnsentRevision} className="absolute left-0 top-4 z-30 w-60 whitespace-normal rounded-lg border border-red-300 bg-white p-2.5 text-[11px] shadow-xl">
                                          <input type="hidden" name="id" value={x.id} />
                                          <div className="mb-1.5 text-stone-800">Delete Revision {x.rev}? It was never sent. The version before it becomes live again.</div>
                                          <button className="rounded bg-red-600 px-2 py-1 font-semibold text-white hover:bg-red-700">Yes, delete it</button>
                                        </form>
                                      </details>
                                    ) : null}
                                  </div>
                                </div>
                              );
                            })}
                            {!anyQ ? (
                              <div className="grid grid-cols-[6.2rem_minmax(0,1fr)] items-center gap-x-2 gap-y-1 whitespace-nowrap text-[11px] leading-tight">
                                {["Quotation", "Sent to manager", "Sent to client", "Mail", "In app"].map((k) => (
                                  <Fragment key={k}><span className="font-medium text-stone-950">{k}</span><span className="flex min-h-[20px] min-w-0 items-center text-stone-950">NA</span></Fragment>
                                ))}
                              </div>
                            ) : null}
                            {!anyQ && missQ ? <Miss /> : null}
                          </div>
                          <div className="absolute bottom-[3.8rem] left-1.5 flex flex-wrap gap-1">
                            {lastQ ? <Link href={`/enquiries/${r.id}/quote?revise=${lastQ.id}`} title={lastQ.sent_at ? "Make a corrected version of the latest quotation" : "Not sent to the client yet: this makes the next revision and keeps the latest one on file. To change it in place, use open under Quotations."} className={ACT_BTN}>＋ Revise</Link> : null}
                            {!["lost", "dormant"].includes(stateOf(r)) && (!hasOrder || !anyQ || costMap.has(r.id)) ? (() => { const cm = costMap.get(r.id); return <Link href={`/enquiries/${r.id}/costing`} title={cm ? (cm.ok ? "The MD has approved the costing: open it" : "A costing is made, waiting for approval: open it") : "Work out the cost of this enquiry (needed before the quotation)"} className={ACT_BTN}>{cm ? (cm.ok && cm.ok === cm.n ? "Costing ✓ approved" : "See costing") : "＋ Generate costing"}</Link>; })() : null}
                            
                            {!anyQ && !["lost", "dormant"].includes(stateOf(r)) ? <Link href={`/enquiries/${r.id}/quote`} scroll={false} className={ACT_BTN}>＋ Quotation</Link> : null}
                            {!["lost", "dormant"].includes(stateOf(r)) ? <Link href={`/quotes/upload?enquiry=${r.id}${lastQ && !lastQ.sent_at ? `&quote=${lastQ.id}` : ""}`} scroll={false} title="A quotation somebody else made: upload it, then keep it as it is or make it in our format" className={ACT_BTN}>＋ Upload quotation</Link> : null}
                          </div>
                        {trails.get(r.id) ? <div className="absolute inset-x-1.5 bottom-1.5 line-clamp-3 border-t border-stone-300 pt-1 text-[10px] font-normal leading-snug text-black"><b>Source:</b> {trails.get(r.id)!.cols.quote}</div> : null}</Td></td>
<td className={`${bd} relative pb-[6.4rem] w-40 min-w-[10rem] max-w-[10rem] border-l border-stone-200`}>{dot()}<Td>
                          <div className="space-y-1.5 whitespace-normal">
                            {(() => {
                              const cards = r.jobs.filter((j) => j.challan_in_no);
                              // a challan file filed on the enquiry but not kept on a card is the copy when there is just one card
                              const loose = r.ch_files.filter((f) => !cards.some((j) => j.file === f.url));
                              return (cards.length ? cards : jw ? [null] : []).map((j, i) => {
                                const doc = j ? docHref(j.file) ?? (cards.length === 1 ? docHref(loose[0]?.url) : null) : null;
                                const f: [string, React.ReactNode][] = [
                                  ["Challan no", j ? (doc ? <a key="n" href={doc} target="_blank" rel="noreferrer" title="Open the challan document" className={`truncate font-semibold ${SEE_LINK}`}>{j.challan_in_no}</a> : <span key="n" className="truncate font-semibold text-stone-950" title="No challan copy saved">{j.challan_in_no}</span>) : NA0],
                                  ["Date", j?.date ? short(j.date) : NA0],
                                  ["Job card", j?.job_no ? <span key="j" className="truncate">{j.job_no}</span> : NA0],
                                  ["Mail", j?.mail ? <Mail key="m" mid={j.mail} label="view mail" /> : NA0],
                                  ["In app", j ? <Link key="a" href={`/challan/${j.id}?back=${here}`} title="Open this challan's page: its details, rollers and file" className={SEE_LINK}>open</Link> : NA0],
                                ];
                                return (
                                  <div key={j?.id ?? `none${i}`} className={j ? oldDate(j.date) : ""}>
                                    <div className="grid grid-cols-[4.6rem_minmax(0,1fr)] items-center gap-x-2 gap-y-1 whitespace-nowrap text-[11px] leading-tight">
                                      {f.map(([k, v]) => <Fragment key={k}><span className="font-medium text-stone-950">{k}</span><span className="flex min-h-[20px] min-w-0 items-center text-stone-950">{v}</span></Fragment>)}
                                    </div>
                                    {j && !doc ? <Link href={`/desk/challan/new?jobcard=${j.id}`} className={`mt-1 block text-[10px] ${SEE_LINK}`}>upload its copy</Link> : null}
                                  </div>
                                );
                              });
                            })()}
                            {!job0 && !jw ? dash0 : null}
                          </div>
                          {jw && !["lost", "dormant"].includes(stateOf(r)) ? <div className="absolute bottom-[3.8rem] left-1.5"><Link href={`/desk/challan/new?enquiry=${r.id}`} title="Upload the challan the rollers came on" className={ACT_BTN}>＋ Challan</Link></div> : null}
                        {trails.get(r.id) ? <div className="absolute inset-x-1.5 bottom-1.5 line-clamp-3 border-t border-stone-300 pt-1 text-[10px] font-normal leading-snug text-black"><b>Source:</b> {trails.get(r.id)!.cols.challan}</div> : null}</Td></td>
<td className={`${bd} relative pb-[6.4rem] w-56 min-w-[14rem] max-w-[14rem] border-l border-stone-200 ${hlk(r.id, "po")}`}>{dot()}<Td>
                          <div className="space-y-1.5 whitespace-normal">
                            {(r.pos_all.length ? r.pos_all : [null]).map((x, i) => {
                              const prt = x?.mail ? routes.get(x.mail) : undefined;
                              const f: [string, React.ReactNode][] = [
                                ["PO no", x ? (docHref(x.pdf) ? <a key="n" href={docHref(x.pdf)!} target="_blank" rel="noreferrer" title="Open the PO document" className={`font-semibold ${SEE_LINK}`}>{x.no ?? "NA"}</a> : <span key="n" className="font-semibold text-stone-950" title="No PO document saved">{x.no ?? "NA"}</span>) : NA0],
                                ["Date", x?.date ? short(x.date) : NA0],
                                ["Came to", prt ? <span key="c" className="block max-w-[9rem] truncate" title="Which of our mailboxes the PO came to">{routeLabel(prt.to_addr, prt.cc_addr, prt.mailbox, prt.arrived_to)}</span> : NA0],
                                ["Mail", x?.mail ? <Mail key="m" mid={x.mail} label="view mail" /> : NA0],
                                ["In app", x ? <Link key="a" href={x.id ? `/po/new?enquiry=${r.id}&edit=${x.id}&back=${here}` : `/enquiries/${r.id}#order`} title="Open this PO's page: its details and file" className={SEE_LINK}>open</Link> : NA0],
                              ];
                              const cands: PoCand[] = [...r.pis_all.map((p) => ({ key: `pi-${p.id}`, label: `PI ${p.no ?? ""}${p.revision > 0 ? " · Rev " + p.revision : ""}` })), ...r.quotes_all.map((q) => ({ key: `quote-${q.id}`, label: `Quotation ${(q.no ?? "").split("/").pop()} · ${q.rev > 0 ? "Rev " + q.rev : "Original"}` }))];
                              const sugKey = [...cands].reverse().find((c) => c.key.startsWith("pi-"))?.key ?? cands[cands.length - 1]?.key;
                              const ordered2 = [...cands.filter((c) => c.key === sugKey).map((c) => ({ ...c, suggested: true })), ...cands.filter((c) => c.key !== sugKey)];
                              return (
                                <div key={i} className={`${x ? oldDate(x.date) : ""}`}>
                                  <div className="grid grid-cols-[4.6rem_minmax(0,1fr)] items-center gap-x-2 gap-y-1 whitespace-nowrap text-[11px] leading-tight">
                                    {f.map(([k, v]) => <Fragment key={k}><span className="font-medium text-stone-950">{k}</span><span className="flex min-h-[20px] min-w-0 items-center text-stone-950">{v}</span></Fragment>)}
                                  </div>
                                  {x && x.id && docHref(x.pdf) ? <div className="mt-1"><PoCheckMenu poId={x.id} options={ordered2} siblings={r.pos_all.filter((q) => q.id && docHref(q.pdf)).map((q) => q.id)} /></div> : null}
                                </div>
                              );
                            })}
                            {!hasPO ? (jw && job0 ? <span className="text-[10px] text-stone-400">no PO (challan only)</span> : missPO && !jw ? <Miss /> : null) : null}
                          </div>
                          {!["lost", "dormant"].includes(stateOf(r)) ? <div className="absolute bottom-[3.8rem] left-1.5"><Link href={`/po/new?enquiry=${r.id}&back=${here}`} title="Upload the PO for this enquiry" className={ACT_BTN}>＋ PO</Link></div> : null}
                        {trails.get(r.id) ? <div className="absolute inset-x-1.5 bottom-1.5 line-clamp-3 border-t border-stone-300 pt-1 text-[10px] font-normal leading-snug text-black"><b>Source:</b> {trails.get(r.id)!.cols.po}</div> : null}</Td></td>
<td className={`${bd} relative pb-[6.4rem] w-40 min-w-[10rem] max-w-[10rem] border-l border-stone-200 ${hlk(r.id, "pi")}`}>{dot()}<Td>
                          <div className="space-y-1.5 whitespace-normal">
                            {(() => {
                              const vs = r.pis_all.filter((x) => x.no === r.pis_all[0]?.no).sort((a, b) => b.revision - a.revision || b.id - a.id);
                              const x = vs[0]; if (!x) return null;
                              const sent = x.sent_via || x.mailed;
                              return (
                                <div key={x.id} className={`leading-tight ${oldDate(x.sent_on ?? x.handed ?? x.date)}`}>
                                  <div className="flex flex-wrap items-baseline gap-x-1.5"><a href={docHref(x.pdf) ?? `/pi/${x.id}`} target="_blank" rel="noreferrer" title="Open the PI" className={`font-semibold ${SEE_LINK}`}>PI {x.no ?? ""}</a><span className={`rounded px-1.5 text-[10px] font-semibold ${x.revision > 0 ? "bg-amber-100 text-amber-900" : "bg-stone-200 text-stone-900"}`}>{x.revision > 0 ? `Rev ${x.revision}` : "Original"}</span></div>
                                  <div className="text-[10px] text-stone-600">{x.date ? short(x.date) : "—"}{x.amt ? ` · ₹${Math.round(x.amt).toLocaleString("en-IN")}` : ""} · {sent ? `sent${x.sent_via ? " · " + (VIA[x.sent_via] ?? x.sent_via) : ""}${x.sent_on ? " " + short(x.sent_on) : ""}` : x.handed ? `with manager · ${short(x.handed)}` : "not sent to client"}</div>
                                  <div className="flex flex-wrap gap-x-2 text-[10px]"><Mail mid={x.mail} label="mail" />{x.revision > 0 ? <Link href={`/pi/${x.id}/changes`} className={SEE_LINK}>what changed</Link> : null}</div>
                                  {vs.length > 1 ? <div className="mt-1 border-t border-stone-200 pt-1 text-[10px] text-stone-600">{vs.slice(1).map((o) => <div key={o.id}>Earlier: <a href={docHref(o.pdf) ?? `/pi/${o.id}`} target="_blank" rel="noreferrer" className={SEE_LINK}>{o.revision > 0 ? `Rev ${o.revision}` : "Original"}</a> · {o.date ? short(o.date) : "—"}{o.amt ? ` · ₹${Math.round(o.amt).toLocaleString("en-IN")}` : ""}</div>)}</div> : null}
                                </div>
                              );
                            })()}
                            {!hasPI ? (missPI ? <Miss /> : dash0) : null}
                          </div>
                          {!["lost", "dormant"].includes(stateOf(r)) ? <div className="absolute bottom-[3.8rem] left-1.5 flex flex-wrap gap-1">{hasPI ? <><Link href={`/pi/new?enquiry=${r.id}&revise=${pi0?.id ?? ""}`} title="Make a corrected version of this PI" className={ACT_BTN}>＋ Revise PI</Link>{pi0 ? <Link href={`/pi/${pi0.id}?draft=1#mail`} title="The email to the client, written for you, with the PI attached" className={ACT_BTN}>✉ Draft mail to client</Link> : null}</> : <Link href={`/pi/new?enquiry=${r.id}`} className={ACT_BTN}>＋ PI</Link>}</div> : null}
                        {trails.get(r.id) ? <div className="absolute inset-x-1.5 bottom-1.5 line-clamp-3 border-t border-stone-300 pt-1 text-[10px] font-normal leading-snug text-black"><b>Source:</b> {trails.get(r.id)!.cols.pi}</div> : null}</Td></td>
                        <td className={`${bd} relative pb-[3.6rem] w-40 min-w-[10rem] max-w-[10rem] border-l border-stone-200`}>{dot()}<Td>{dsp ? <Stamp date={short(dsp)}><Mail mid={r.disp_mail[0]?.mid} label="Mail sent" /></Stamp> : missDisp ? <Miss /> : dash0}</Td></td>
                        <td className={`${bd} relative pb-[3.6rem] w-40 min-w-[10rem] max-w-[10rem] border-l border-stone-200 ${hlk(r.id, "inv")}`}>{dot()}<Td>{inv0 ? <div className="flex flex-col gap-1"><FR l="Date">{inv0.date ? short(inv0.date) : "NA"}</FR><FR l="Amount">{inv0.amt != null ? `₹${Math.round(inv0.amt).toLocaleString("en-IN")}` : "NA"}{r.invs_all.length > 1 ? <span className="text-stone-500"> +{r.invs_all.length - 1} more</span> : null}</FR><FR l="Tally">{docHref(inv0.tcopy) ? <a href={docHref(inv0.tcopy)!} target="_blank" rel="noreferrer" className={SEE_LINK}>{inv0.no ?? "invoice"} ↗</a> : <Link href={`/invoices/${inv0.id}`} className={SEE_LINK}>{inv0.no ?? "invoice"} ↗</Link>}</FR><FR l="Mail">{inv0.mail || (inv0.pdf && !/tally-invoices/i.test(inv0.pdf) ? docHref(inv0.pdf) : null) ? <>{inv0.mail ? <Mail mid={inv0.mail} label="mail ↗" /> : null}{inv0.mail && (inv0.pdf && !/tally-invoices/i.test(inv0.pdf) ? docHref(inv0.pdf) : null) ? " · " : null}{(inv0.pdf && !/tally-invoices/i.test(inv0.pdf) ? docHref(inv0.pdf) : null) ? <a href={(inv0.pdf && !/tally-invoices/i.test(inv0.pdf) ? docHref(inv0.pdf) : null)!} target="_blank" rel="noreferrer" className={SEE_LINK}>PDF ↗</a> : null}</> : <span className="text-stone-500">no record found</span>}</FR></div> : missInv ? <Miss /> : dash0}{trails.get(r.id) ? <div className="absolute inset-x-1.5 bottom-1.5 line-clamp-3 border-t border-stone-300 pt-1 text-[10px] font-normal leading-snug text-black"><b>Source:</b> {trails.get(r.id)!.cols.inv}</div> : null}</Td></td>
                        <td className={`${bd} relative pb-[3.6rem] w-40 min-w-[10rem] max-w-[10rem] border-l border-stone-200 ${hlk(r.id, "pay")}`}>{dot()}<Td>{hasInv && r.invs_all.every((x) => x.tally) ? (pendingTotal > 0 ? <div className="mb-1 font-semibold text-red-700" title="Still open in Tally">Outstanding ₹{Math.round(pendingTotal).toLocaleString("en-IN")}</div> : <div className="mb-1 text-[12px] font-bold text-emerald-700">✓ Yes</div>) : pay0?.date ? <div className="mb-1 text-[12px] font-bold text-emerald-700">✓ Yes</div> : unpaid ? <div className="mb-1 font-semibold text-amber-700">Outstanding</div> : dash0}{(pay0 || (hasInv && pendingTotal === 0)) ? <div className="flex flex-col gap-1"><FR l="Date">{pay0?.date ? short(pay0.date) : "NA"}</FR><FR l="Amount">{pay0?.amt != null ? `₹${Math.round(pay0.amt).toLocaleString("en-IN")}` : "NA"}{r.pays_all.length > 1 ? <span className="text-stone-500"> +{r.pays_all.length - 1} more</span> : null}</FR><FR l="Tally">{pay0?.doc && docHref(pay0.doc) ? <a href={docHref(pay0.doc)!} target="_blank" rel="noreferrer" className={SEE_LINK}>receipt ↗</a> : <span className="text-stone-500">no record found</span>}</FR><FR l="Mail">{pay0?.mail ? <Mail mid={pay0.mail} label="mail ↗" /> : <span className="text-stone-500">no record found</span>}</FR></div> : null}{trails.get(r.id) ? <div className="absolute inset-x-1.5 bottom-1.5 line-clamp-3 border-t border-stone-300 pt-1 text-[10px] font-normal leading-snug text-black"><b>Source:</b> {trails.get(r.id)!.cols.pay}</div> : null}</Td></td>
                        <td className={`${bd} relative pb-[3.6rem] max-w-[5rem] px-1 py-1 text-[9.5px] text-stone-500`}><EditCell id={r.id} field="client_ref" value={r.ref} placeholder="—" width="w-16" className="text-[9.5px]" /></td>
                      </>}
                      {on("contact") && <>
                        <td className={bd}><Td>{r.source ?? dash0}</Td></td>
                        <td className={bd}><Td><MailLink mid={r.mail_in} label="open mail" /></Td></td>
                        <td className={bd}><Td>{r.contact?.name ?? dash0}
                          <More n={r.people.length > 1 ? r.people.length - 1 : 0} title={`People on this enquiry (${r.people.length})`}>
                            {r.people.map((c, i) => <div key={i} className="border-t border-stone-100 py-1 first:border-0"><b>{c.name ?? c.email}</b>{c.des ? ` · ${c.des}` : ""}<div className="text-stone-600">{[c.phone, c.email].filter(Boolean).join(" · ")}</div></div>)}
                            <Link href={`/clients/${r.client_id}`} className="mt-1 block text-red-700 hover:underline">All contacts of the company ↗</Link>
                          </More></Td></td>
                        <td className={bd}><Td>{r.contact?.des ?? dash0}</Td></td>
                        <td className={bd}><Td>{r.contact?.email ? <a className="hover:text-red-700" href={`mailto:${r.contact.email}`}>{r.contact.email}</a> : dash0}</Td></td>
                        <td className={bd}><Td>{r.contact?.phone ?? dash0}</Td></td>
                      </>}
                      {on("roll") && <>
                        <td className={bd}><Td><EditCell id={r.id} field="roll_type" value={r.roll?.type ?? null} width="w-32" />
                          <More n={r.rolls_all.length > 1 ? r.rolls_all.length - 1 : 0} title={`All rolls in this enquiry (${r.rolls_all.length})`} wide>
                            <table className="w-full text-[10.5px]"><thead><tr className="text-left text-stone-500"><th>Roll</th><th>Qty</th><th>Dia × FL</th><th>Shell OD/thk</th><th>Shaft OD</th><th>Bearing</th><th>Coating</th></tr></thead>
                              <tbody>{r.rolls_all.map((x, i) => <tr key={i} className="border-t border-stone-100"><td className="pr-1">{x.type ?? "—"}{x.section ? ` (${x.section})` : ""}</td><td>{x.qty ?? "—"}</td><td>{x.dia ?? "—"} × {x.fl ?? "—"}</td><td>{x.shell_od ?? "—"}{x.shell_thk ? ` / ${x.shell_thk}` : ""}</td><td>{x.shaft_od ?? "—"}</td><td>{x.bearing_no ?? "—"}</td><td>{x.coating ?? "—"}</td></tr>)}</tbody></table>
                          </More></Td></td>
                        <td className={bd}><Td>{rl?.section ?? dash0}</Td></td>
                        <td className={bd}><Td><EditCell id={r.id} field="coating" value={r.roll?.coating ?? null} width="w-24" /></Td></td>
                        <td className={bd}><Td right><EditCell id={r.id} field="qty" kind="number" value={r.roll?.qty != null ? String(r.roll.qty) : null} width="w-10" /></Td></td>
                        <td className={bd}><Td right><EditCell id={r.id} field="dia" kind="number" value={r.roll?.dia != null ? String(r.roll.dia) : null} width="w-12" /></Td></td>
                        <td className={bd}><Td right><EditCell id={r.id} field="fl" kind="number" value={r.roll?.fl != null ? String(r.roll.fl) : null} width="w-14" /></Td></td>
                        <td className={bd}><Td right>{nz(rl?.shell_od) ?? dash0}</Td></td>
                        <td className={bd}><Td right>{nz(rl?.shell_thk) ?? dash0}</Td></td>
                        <td className={bd}><Td right>{nz(rl?.shaft_od) ?? dash0}</Td></td>
                        <td className={bd}><Td>{rl?.bearing_no ?? dash0}</Td></td>
                        <td className={bd}><Td>{rl?.shell_material ?? dash0}</Td></td>
                        <td className={bd}><Td>{rl?.drawing_link ? <FileLink url={rl.drawing_link} href={/^https?:/i.test(rl.drawing_link) ? rl.drawing_link : undefined} label={rl.drawing_no ?? "open"} /> : (rl?.drawing_no ?? dash0)}</Td></td>
                      </>}
                      {on("quote") && <>
                        <td className={bd}><Td>{q ? <>{lastQ ? <Link href={`/quotes/${lastQ.id}`} className="font-semibold hover:text-red-700">{q.no}</Link> : q.no}{q.rev > 0 ? <span className="ml-1 text-stone-500">R{q.rev}</span> : null}</> : missQ ? <Miss /> : dash0}
                          <More n={r.quotes_all.length > 1 ? r.quotes_all.length : 0} title="Quotation versions">
                            {r.quotes_all.map((x) => <div key={x.id} className="flex items-center justify-between gap-2 border-t border-stone-100 py-1 first:border-0"><span><b>{x.no}</b>{x.rev > 0 ? ` R${x.rev}` : ""} · {x.date ? short(x.date) : "—"}{x.value ? ` · ${money(x.value)}` : ""}</span><FileLink href={qHref(x)} label="PDF" /></div>)}
                          </More></Td></td>
                        <td className={bd}><Td>{q?.date ? short(q.date) : dash0}</Td></td>
                        <td className={bd}><Td>{lastQ ? <FileLink href={qHref(lastQ)} label="PDF" /> : dash0}</Td></td>
                        <td className={bd}><Td>{q?.sent_at ? <>{short(q.sent_at)}{q.via ? <span className="ml-1 text-stone-500">{VIA[q.via] ?? q.via}</span> : null}</> : q?.handed_at ? <span className="text-amber-800">with manager</span> : dash0}</Td></td>
                        <td className={bd}><Td><MailLink mid={r.mail_out} label="Mail sent" /></Td></td>
                        <td className={bd}><Td right>{q?.value ? money(q.value) : dash0}</Td></td>
                      </>}
                      {on("po") && <>
                        <td className={bd}><Td>{r.po?.no ?? (missPO ? <Miss /> : dash0)}
                          <More n={r.pos_all.length > 1 ? r.pos_all.length - 1 : 0} title="Purchase orders">
                            {r.pos_all.map((x, i) => <div key={i} className="flex items-center justify-between gap-2 border-t border-stone-100 py-1 first:border-0"><span><b>{x.no ?? "—"}</b> · {x.date ? short(x.date) : "—"}{x.value ? ` · ${money(x.value)}` : ""}</span><FileLink url={x.pdf} label="file" /></div>)}
                          </More></Td></td>
                        <td className={bd}><Td>{r.po?.date ? short(r.po.date) : dash0}</Td></td>
                        <td className={bd}><Td right>{r.po?.value ? money(r.po.value) : dash0}</Td></td>
                        <td className={bd}><Td>{hasPO ? <FileLink url={r.pos_all.find((x) => x.pdf)?.pdf} /> : dash0}</Td></td>
                      </>}
                      {on("pi") && <>
                        <td className={bd}><Td>{r.pi?.no ?? (missPI ? <Miss /> : dash0)}
                          <More n={r.pis_all.length > 1 ? r.pis_all.length - 1 : 0} title="Proforma invoices">
                            {r.pis_all.map((x) => <div key={x.id} className="flex items-center justify-between gap-2 border-t border-stone-100 py-1 first:border-0"><span><b>{x.no ?? "—"}</b> · {x.date ? short(x.date) : "—"}{x.amt ? ` · ${money(x.amt)}` : ""}{x.adv ? ` · advance ${money(x.adv)}` : ""}</span><FileLink url={x.pdf} label="file" /></div>)}
                          </More></Td></td>
                        <td className={bd}><Td>{r.pi?.date ? short(r.pi.date) : dash0}</Td></td>
                        <td className={bd}><Td right>{r.pi?.amt ? money(sum(r.pis_all.map((x) => x.amt))) : dash0}</Td></td>
                        <td className={bd}><Td right>{adv ? money(adv) : hasPI && (hasInv || hasPay) ? <Miss what="not recorded" /> : dash0}</Td></td>
                        <td className={bd}><Td>{hasPI ? <FileLink url={r.pis_all.find((x) => x.pdf)?.pdf} /> : dash0}</Td></td>
                      </>}
                      {on("disp") && <>
                        <td className={bd}><Td>{r.jobs[0]?.job_no ?? dash0}<More n={r.jobs.length > 1 ? r.jobs.length - 1 : 0} title="Job cards">{r.jobs.map((x, i) => <div key={i} className="border-t border-stone-100 py-1 first:border-0"><b>{x.job_no ?? "—"}</b> · challan in {x.challan_in_no ?? "—"}</div>)}</More></Td></td>
                        <td className={bd}><Td>{r.jobs.find((x) => x.challan_in_no)?.challan_in_no ?? dash0}</Td></td>
                        <td className={bd}><Td>{r.disp[0] ? <>{r.disp[0].no}{r.disp[0].date ? <span className="ml-1 text-stone-500">{short(r.disp[0].date)}</span> : null}</> : r.disp_mail[0]?.date ? short(r.disp_mail[0].date) : missDisp ? <Miss /> : dash0}</Td></td>
                        <td className={bd}><Td><MailLink mid={r.disp_mail[0]?.mid} label="dispatch mail" /></Td></td>
                      </>}
                      {on("bill") && <>
                        <td className={bd}><Td>{r.inv?.no ?? (missInv ? <Miss /> : dash0)}
                          <More n={r.invs_all.length > 1 ? r.invs_all.length - 1 : 0} title="Tax invoices">
                            {r.invs_all.map((x) => <div key={x.id} className="flex items-center justify-between gap-2 border-t border-stone-100 py-1 first:border-0"><span><b>{x.no ?? "—"}</b> · {x.date ? short(x.date) : "—"}{x.amt ? ` · ${money(x.amt)}` : ""}</span><Link href={`/invoices/${x.id}`} className="text-red-700 hover:underline">open</Link></div>)}
                          </More></Td></td>
                        <td className={bd}><Td>{r.inv?.date ? short(r.inv.date) : dash0}</Td></td>
                        <td className={bd}><Td right>{r.inv?.amt ? money(r.inv.amt) : dash0}</Td></td>
                        <td className={bd}><Td>{hasInv ? (r.invs_all.find((x) => x.pdf) ? <FileLink url={r.invs_all.find((x) => x.pdf)?.pdf} /> : <Link href={`/invoices/${r.invs_all[0].id}`} className="text-red-700 hover:underline">open</Link>) : dash0}</Td></td>
                        <td className={bd}><Td>{r.pay?.date ? short(r.pay.date) : unpaid ? <span className="font-semibold text-amber-700">Outstanding</span> : dash0}</Td></td>
                        <td className={bd}><Td right>{r.pay?.amt ? money(r.pay.amt) : dash0}</Td></td>
                      </>}
                      {on("status") && <>
                        <td className={bd}><Td><EditCell id={r.id} field="next_followup" kind="date" value={r.nf} display={r.nf ? short(r.nf) : null} width="w-28" /></Td></td>
                        <td className={bd}><Td><EditCell id={r.id} field="lost_reason" value={r.lost_reason} width="w-40" /></Td></td>
                        <td className={bd}><Td><EditCell id={r.id} field="remarks" value={(r.remarks ?? "").replace(/\s*\|?\s*From email:.*$/i, "").trim() || null} width="w-56" placeholder="add a note" /></Td></td>
                      </>}
                    </tr>
                  );
                })}
                {shown.length === 0 && <tr><td colSpan={12} className="py-8 text-center text-stone-600">Nothing for this selection{period.label ? <> ({period.label})</> : null}.{period.key !== "all" ? <> Try <Link className="font-semibold text-red-700 underline" href={dash({ period: "fy0" })}>this financial year</Link> or <Link className="font-semibold text-red-700 underline" href={dash({ period: "all" })}>all time</Link>.</> : null}</td></tr>}
              </tbody>
            </table>
          </div>
          {picked.length > limit && (
            <div className="mt-3 flex flex-wrap items-center gap-2 text-[12px] text-stone-700">
              <span>Showing {limit} of {picked.length}.</span>
              <Link href={dash({ n: String(limit + 100) })} scroll={false} className="rounded-lg border border-stone-300 bg-white px-3 py-1.5 font-semibold text-stone-900 hover:border-stone-600">Show 100 more</Link>
              {picked.length <= 600 && <Link href={dash({ n: String(picked.length) })} scroll={false} className="rounded-lg border border-stone-300 bg-white px-3 py-1.5 font-semibold text-stone-900 hover:border-stone-600">Show all {picked.length}</Link>}
              <span className="text-stone-500">or narrow it with the filters above</span>
            </div>
          )}
        </Card>
      </div>
      )}

      {/* one company opened: only that company, no whole-business money or totals */}
      {!oneCompany && !act && (<>
      <div className="mt-12 border-t border-stone-200 pt-8"><Suspense fallback={null}><MoneyDash /></Suspense></div>


      <details className="mt-8 rounded-xl border border-stone-300 bg-white p-3 shadow-[0_1px_2px_rgba(28,25,23,0.06)]">
        <summary className="cursor-pointer text-[13px] font-semibold text-stone-900">Money at stake · approximate</summary>
        <div className="mt-2 grid grid-cols-2 gap-2 lg:grid-cols-4">
          {[
            { l: "Never quoted · last 90 days", b: risk.notQuotedRecent, t: "text-red-600" },
            { l: "Never quoted · older", b: risk.notQuotedOld, t: "text-stone-800" },
            { l: "Quotation sent", b: risk.awaitingPO, t: "text-amber-700" },
            { l: "Lost / regret", b: risk.lost, t: "text-stone-800" },
          ].map((x) => (
            <div key={x.l} className="rounded-lg bg-stone-50 px-3 py-2">
              <div className="text-[10.5px] font-semibold uppercase tracking-wide text-stone-700">{x.l}</div>
              <div className={`text-lg font-semibold tabular-nums ${x.t}`}>≈ {inrShort(x.b.value)}</div>
              <div className="text-[11px] text-stone-700">{x.b.n} enquiries · {x.b.exact} priced · {x.b.est} estimated</div>
            </div>
          ))}
        </div>
        <p className="mt-2 text-[11px] text-stone-600">Quotation value where one exists, else roll size × rate card (Mohit&apos;s formula), else a typical order. Invoiced / received / outstanding will come from Tally.</p>
      </details>
      </>)}
    </>
  );
}
