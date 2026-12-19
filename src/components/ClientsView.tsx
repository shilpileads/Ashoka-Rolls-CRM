import Link from "@/components/NoPrefetchLink";
import { query } from "@/lib/db";
import { PageHead } from "@/components/ui";
import { inrShort } from "@/lib/estimate";
import { companies, healthOf, HEALTH_LABEL, daysSince, type Health } from "@/lib/metrics";
import { enquiryRows, passes, stateOf, type ERow, type RowFilter } from "@/lib/rows";
import { resolvePeriod } from "@/lib/period";
import { listSalesManagers } from "@/lib/data";
import { benchValues, rowValue } from "@/lib/value";
import ViewTabs from "@/components/ViewTabs";
import { ensureReviewColumn, keepCompany, removeCompany } from "@/lib/companyReview";

type SP = Record<string, string | string[] | undefined>;
const first = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) || undefined;
const many = (v: string | string[] | undefined) => (v === undefined ? [] : Array.isArray(v) ? v : [v]).filter(Boolean);
const HTONE: Record<string, string> = { regular: "bg-emerald-100 text-emerald-900", active: "bg-sky-100 text-sky-900", slipping: "bg-amber-100 text-amber-900", silent: "bg-red-100 text-red-800", never: "bg-stone-100 text-stone-700" };

interface Agg { id: number; name: string; in_tally: boolean; n: number; toquote: number; withmgr: number; quoted: number; won: number; openV: number; openEst: number; wonV: number; last: string | null; mgrs: Map<string, number> }

/** Every company with its own numbers: its enquiries by status, what is open and what that is worth, what Tally says it was billed and owes. */
export default async function ClientsView({ sp }: { sp: SP }) {
  const period = resolvePeriod(first(sp.period) ?? "all", new Date(), { from: first(sp.pf), to: first(sp.pt), months: [] });
  const mode: "in" | "out" | "all" = first(sp.tally) === "out" ? "out" : first(sp.tally) === "in" ? "in" : "all";
  const rf: RowFilter = { mode, location: [], market: [], industry: [], type: many(sp.type), jw: [], manager: many(sp.manager), bucket: [], client: [], age: [], source: [], asg: [] };
  const hl = first(sp.h) ?? "";
  const rv = first(sp.rv) ?? "";
  const sort = first(sp.o) ?? "value";

  const [raw, wm, cos, users, bench] = await Promise.all([
    enquiryRows(period.from ?? null, period.to ?? null), enquiryRows(null, null, "withmgr"),
    companies({ mode: "all", location: [], market: [], industry: [], type: [], jw: [], manager: [], bucket: [], client: [] }), listSalesManagers(), benchValues(),
  ]);
  await ensureReviewColumn();
  const reviewed = new Set((await query<{ id: number }>("SELECT id FROM clients WHERE reviewed")).map((r) => r.id));
  const have = new Set(raw.map((r) => r.id));
  const pool = [...raw, ...wm.filter((r) => !have.has(r.id))];
  const coById = new Map(cos.map((c) => [c.id, c]));

  const build = (f: RowFilter): Map<number, Agg> => {
    const m = new Map<number, Agg>();
    for (const r of pool) {
      if (!passes(r, f)) continue;
      const st = stateOf(r);
      const a = m.get(r.client_id) ?? { id: r.client_id, name: r.company, in_tally: r.in_tally, n: 0, toquote: 0, withmgr: 0, quoted: 0, won: 0, openV: 0, openEst: 0, wonV: 0, last: null, mgrs: new Map() };
      a.n++; if (r.d && (!a.last || r.d > a.last)) a.last = r.d;
      if (r.manager) a.mgrs.set(r.manager, (a.mgrs.get(r.manager) ?? 0) + 1);
      const v = rowValue(r, bench);
      if (st === "toquote") a.toquote++; else if (st === "withmgr") a.withmgr++; else if (st === "quoted") a.quoted++; else if (st === "po") { a.won++; a.wonV += v.v; }
      if (st === "toquote" || st === "withmgr" || st === "quoted") { a.openV += v.v; if (v.how !== "quote" && v.how !== "po") a.openEst += v.v; }
      m.set(r.client_id, a);
    }
    return m;
  };
  const health = (id: number): Health => { const c = coById.get(id); return c ? healthOf(c) : "never"; };
  const keep = (a: Agg) => (!hl || (hl === "open" ? a.toquote + a.withmgr + a.quoted > 0 : health(a.id) === hl)) && (!rv || (rv === "todo" ? !reviewed.has(a.id) : reviewed.has(a.id)));

  const main = [...build(rf).values()].filter(keep);
  // counts for each chip: what you would get by picking it, with everything else as it is now
  const countWith = (patch: Partial<RowFilter>, hlOverride?: string) => [...build({ ...rf, ...patch }).values()].filter((a) => (hlOverride === undefined ? keep(a) : !hlOverride || (hlOverride === "open" ? a.toquote + a.withmgr + a.quoted > 0 : health(a.id) === hlOverride))).length;

  const fy = `${new Date().getMonth() >= 3 ? new Date().getFullYear() : new Date().getFullYear() - 1}-04-01`;
  const [billed, owed] = await Promise.all([
    query<{ client_id: number; v: number }>(`SELECT client_id, sum(a)::float8 AS v FROM (SELECT DISTINCT ON (COALESCE(i.invoice_no, i.id::text)) e.client_id, i.amount AS a FROM invoices i JOIN enquiries e ON e.id=i.enquiry_id
        WHERE i.invoice_date >= $1::date ORDER BY COALESCE(i.invoice_no, i.id::text), (i.tally_guid IS NOT NULL) DESC) x GROUP BY 1`, [fy]),
    query<{ client_id: number; v: number }>("SELECT client_id, sum(pending)::float8 AS v FROM tally_bills WHERE client_id IS NOT NULL GROUP BY 1"),
  ]);
  // each company's whole journey in numbers, whatever the time frame: so a person can decide whether it stays
  const st = new Map((await query<{ client_id: number; qs: number; po: number; inv: number; first: string | null; lastm: string | null }>(
    `SELECT c.id AS client_id,
       (SELECT count(*) FROM quotes q JOIN enquiries e ON e.id=q.enquiry_id WHERE e.client_id=c.id AND NOT q.is_test AND (q.sent_at IS NOT NULL OR q.status='sent'))::int AS qs,
       (SELECT count(*) FROM purchase_orders p JOIN enquiries e ON e.id=p.enquiry_id WHERE e.client_id=c.id)::int AS po,
       (SELECT count(*) FROM invoices i JOIN enquiries e ON e.id=i.enquiry_id WHERE e.client_id=c.id)::int AS inv,
       (SELECT min(e.enquiry_date)::text FROM enquiries e WHERE e.client_id=c.id AND e.duplicate_of IS NULL) AS first,
       (SELECT max(m.sent_at)::date::text FROM emails m WHERE m.client_id=c.id) AS lastm
     FROM clients c WHERE NOT c.hidden`)).map((r) => [r.client_id, r]));
  const billedBy = new Map(billed.map((r) => [r.client_id, r.v])), owedBy = new Map(owed.map((r) => [r.client_id, r.v]));

  const ordered = [...main].sort((a, b) =>
    sort === "name" ? a.name.localeCompare(b.name) : sort === "billed" ? (billedBy.get(b.id) ?? 0) - (billedBy.get(a.id) ?? 0) : sort === "owed" ? (owedBy.get(b.id) ?? 0) - (owedBy.get(a.id) ?? 0) : sort === "recent" ? (b.last ?? "").localeCompare(a.last ?? "") : b.openV - a.openV);

  const qs = (set: Record<string, string | null>) => {
    const n = new URLSearchParams(); n.set("v", "cli");
    for (const [k, v] of Object.entries(sp)) if (k !== "v") for (const x of Array.isArray(v) ? v : v ? [v] : []) n.append(k, x);
    for (const [k, v] of Object.entries(set)) { n.delete(k); if (v !== null) n.set(k, v); }
    return `/?${n.toString()}`;
  };
  const chip = (label: string, n: number, on: boolean, href: string) => (
    <Link key={label} href={href} scroll={false} className={`rounded-lg border px-2.5 py-1 text-[12px] ${on ? "border-red-500 bg-red-50 font-semibold text-red-800" : "border-stone-300 bg-white text-stone-900 hover:border-stone-600"}`}>{label}{n >= 0 ? <b className="ml-1 tabular-nums">{n}</b> : null}</Link>
  );
  const row = (label: string, chips: React.ReactNode) => (<div className="mt-1.5 flex flex-wrap items-center gap-1.5"><span className="w-24 shrink-0 text-[11px] font-bold uppercase tracking-wide text-stone-500">{label}</span>{chips}</div>);
  const presets: [string, string][] = [["l12", "Last 12 months"], ["fy0", "This FY"], ["m0", "This month"], ["m1", "Last month"], ["d30", "Last 30 days"], ["all", "All time"]];
  const tot = main.reduce((t, a) => ({ open: t.open + a.openV, est: t.est + a.openEst, billed: t.billed + (billedBy.get(a.id) ?? 0), owed: t.owed + (owedBy.get(a.id) ?? 0), won: t.won + a.wonV }), { open: 0, est: 0, billed: 0, owed: 0, won: 0 });
  const hdr = "px-2 pb-1.5 text-left text-[9.5px] font-semibold uppercase tracking-wider text-stone-600";

  return (
    <>
      <PageHead title="Dashboard" sub={`${main.length} companies · ${period.label}`} />
      <ViewTabs v="cli" />
      <div className="mb-3 grid grid-cols-2 gap-2 lg:grid-cols-4">
        {[
          { l: "Companies", v: String(main.length), s: `${main.filter((a) => a.in_tally).length} clients · ${main.filter((a) => !a.in_tally).length} leads` },
          { l: "Open prospect value", v: inrShort(tot.open), s: `if every open enquiry converts · ${inrShort(tot.open - tot.est)} quoted, ${inrShort(tot.est)} estimated` },
          { l: "Billed this FY", v: inrShort(tot.billed), s: "Tally invoices, with GST" },
          { l: "Outstanding", v: inrShort(tot.owed), s: "open bills in Tally" },
        ].map((t) => (
          <div key={t.l} className="rounded-xl border border-stone-300 bg-white px-4 py-2.5 shadow-[0_1px_2px_rgba(28,25,23,0.06)]"><div className="text-[11px] font-bold uppercase tracking-wide text-stone-700">{t.l}</div><div className="text-2xl font-semibold tabular-nums">{t.v}</div><div className="text-[11.5px] text-stone-600">{t.s}</div></div>
        ))}
      </div>
      <div className="mb-3 rounded-xl border border-stone-300 bg-white px-3 py-2">
        {row("Time frame", presets.map(([k, l]) => chip(l, -1, (first(sp.period) ?? "l12") === k, qs({ period: k, pf: null, pt: null }))).map((c, i) => <span key={i}>{c}</span>))}
        {row("Who", [["all", "All"], ["in", "Clients"], ["out", "Leads"]].map(([k, l]) => chip(l, countWith({ mode: k as RowFilter["mode"] }), mode === k, qs({ tally: k }))))}
        {row("Status", [["", "Any"], ["open", "Has open enquiries"], ["regular", "Regular"], ["active", "Active"], ["slipping", "Slipping"], ["silent", "Silent"], ["never", "Never ordered"]].map(([k, l]) => chip(l, countWith({}, k), hl === k, qs({ h: k || null }))))}
        {row("Review", [["", "All"], ["todo", "Not looked at yet"], ["kept", "Kept"]].map(([k, l]) => chip(l, -1, rv === k, qs({ rv: k || null }))))}
        {row("Work", [["jobwork", "Jobwork"], ["new_roll", "New roll"]].map(([k, l]) => chip(l, countWith({ type: [k] }), rf.type.includes(k), qs({ type: rf.type.length === 1 && rf.type[0] === k ? null : k }))))}
        {row("Sales manager", users.map((u) => chip(u.name, countWith({ manager: [String(u.id)] }), rf.manager.includes(String(u.id)), qs({ manager: rf.manager.length === 1 && rf.manager[0] === String(u.id) ? null : String(u.id) }))))}
        {row("Sort by", [["value", "Open value"], ["billed", "Billed this FY"], ["owed", "Outstanding"], ["recent", "Latest enquiry"], ["name", "Name"]].map(([k, l]) => chip(l, -1, sort === k, qs({ o: k }))).map((c, i) => <span key={i}>{c}</span>))}
      </div>
      <div className="overflow-x-auto rounded-xl border border-stone-300 bg-white shadow-[0_1px_2px_rgba(28,25,23,0.06)]">
        <table className="w-full border-separate border-spacing-0 text-[12px]">
          <thead><tr className="bg-stone-50">
            <th className={`${hdr} sticky left-0 z-10 min-w-[16rem] bg-stone-50 pt-2`}>Company</th><th className={hdr}>Sales manager</th>
            <th className={`${hdr} text-right`}>Enquiries</th><th className={`${hdr} text-right`}>Quote due</th><th className={`${hdr} text-right`}>With manager</th><th className={`${hdr} text-right`}>Quotation sent</th><th className={`${hdr} text-right`}>Orders</th>
            <th className={`${hdr} text-right`}>Open value</th><th className={`${hdr} text-right`}>Billed this FY</th><th className={`${hdr} text-right`}>Outstanding</th><th className={hdr}>Last order</th><th className={hdr}>Quotes sent</th><th className={hdr}>POs</th><th className={hdr}>Invoices</th><th className={hdr}>First enquiry → last mail</th><th className={hdr}>Journey</th><th className={hdr}>Keep or remove</th>
          </tr></thead>
          <tbody>
            {ordered.slice(0, 700).map((a) => {
              const h = health(a.id), c = coById.get(a.id), last = daysSince(c?.last_order ?? null);
              const mg = [...a.mgrs.entries()].sort((x, y) => y[1] - x[1])[0]?.[0] ?? "—";
              const journey = `/?period=all&tally=all&m=all&cols=journey,quote,po,pi,disp,bill&client=${a.id}`;
              return (
                <tr key={a.id} className="group hover:bg-stone-50">
                  <td className="sticky left-0 z-10 border-t border-stone-200 bg-white px-2 py-1.5 group-hover:bg-stone-50">
                    <Link href={journey} className="font-semibold text-stone-950 hover:text-red-700">{a.name}</Link>
                    <span className={`ml-1.5 rounded px-1 text-[9px] font-bold ${a.in_tally ? "bg-emerald-100 text-emerald-900" : "bg-sky-100 text-sky-900"}`}>{a.in_tally ? "CLIENT" : "LEAD"}</span>
                    <span className={`ml-1 rounded-full px-1.5 text-[9.5px] font-semibold ${HTONE[h]}`}>{HEALTH_LABEL[h]}</span>
                  </td>
                  <td className="border-t border-stone-200 px-2 py-1.5">{mg}</td>
                  <td className="border-t border-stone-200 px-2 py-1.5 text-right tabular-nums">{a.n}</td>
                  <td className={`border-t border-stone-200 px-2 py-1.5 text-right tabular-nums ${a.toquote ? "font-semibold text-red-700" : "text-stone-400"}`}>{a.toquote || "—"}</td>
                  <td className={`border-t border-stone-200 px-2 py-1.5 text-right tabular-nums ${a.withmgr ? "font-semibold text-sky-700" : "text-stone-400"}`}>{a.withmgr || "—"}</td>
                  <td className={`border-t border-stone-200 px-2 py-1.5 text-right tabular-nums ${a.quoted ? "font-semibold text-amber-700" : "text-stone-400"}`}>{a.quoted || "—"}</td>
                  <td className="border-t border-stone-200 px-2 py-1.5 text-right tabular-nums">{a.won ? `${a.won} · ${inrShort(a.wonV)}` : "—"}</td>
                  <td className="border-t border-stone-200 px-2 py-1.5 text-right tabular-nums" title={a.openEst ? `of which ${inrShort(a.openEst)} is an estimate` : "from quotations"}>{a.openV ? `${a.openEst ? "≈ " : ""}${inrShort(a.openV)}` : "—"}</td>
                  <td className="border-t border-stone-200 px-2 py-1.5 text-right tabular-nums">{billedBy.get(a.id) ? inrShort(billedBy.get(a.id)!) : "—"}</td>
                  <td className={`border-t border-stone-200 px-2 py-1.5 text-right tabular-nums ${owedBy.get(a.id) ? "font-semibold text-red-700" : "text-stone-400"}`}>{owedBy.get(a.id) ? inrShort(owedBy.get(a.id)!) : "—"}</td>
                  <td className="border-t border-stone-200 px-2 py-1.5 text-stone-700">{last === null ? "never" : last === 0 ? "today" : `${last} d ago`}</td>
                  <td className="border-t border-stone-200 px-2 py-1.5 text-right tabular-nums">{st.get(a.id)?.qs || "—"}</td>
                  <td className="border-t border-stone-200 px-2 py-1.5 text-right tabular-nums">{st.get(a.id)?.po || "—"}</td>
                  <td className="border-t border-stone-200 px-2 py-1.5 text-right tabular-nums">{st.get(a.id)?.inv || "—"}</td>
                  <td className="whitespace-nowrap border-t border-stone-200 px-2 py-1.5 text-[11px] text-stone-700">{st.get(a.id)?.first ? new Date(st.get(a.id)!.first! + "T00:00:00").toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "2-digit" }) : "—"} → {st.get(a.id)?.lastm ? new Date(st.get(a.id)!.lastm! + "T00:00:00").toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "2-digit" }) : "—"}</td>
                  <td className="border-t border-stone-200 px-2 py-1.5"><Link href={journey} className="text-red-700 hover:underline">open →</Link></td>
                  <td className="whitespace-nowrap border-t border-stone-200 px-2 py-1.5">
                    {reviewed.has(a.id) ? <span className="mr-1.5 text-[11px] font-semibold text-emerald-700">✓ kept</span> : (
                      <form action={keepCompany} className="mr-1.5 inline"><input type="hidden" name="id" value={a.id} /><button title="I looked at it: it stays" className="rounded border border-emerald-300 bg-emerald-50 px-2 py-0.5 text-[11px] font-semibold text-emerald-800 hover:border-emerald-600">Keep</button></form>
                    )}
                    {!a.in_tally && !(st.get(a.id)?.inv) && <form action={removeCompany} className="inline"><input type="hidden" name="id" value={a.id} /><button title="Hide this company and put its enquiries in the Bin" className="rounded border border-red-300 bg-red-50 px-2 py-0.5 text-[11px] font-semibold text-red-700 hover:border-red-600">Remove</button></form>}
                  </td>
                </tr>
              );
            })}
            {ordered.length === 0 && <tr><td colSpan={17} className="py-8 text-center text-stone-600">No companies for this selection.</td></tr>}
          </tbody>
        </table>
      </div>
      {ordered.length > 700 && <div className="mt-2 text-[11px] text-stone-600">Showing the first 700 of {ordered.length}: narrow it with the filters.</div>}
    </>
  );
}
