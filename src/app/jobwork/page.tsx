import Link from "@/components/NoPrefetchLink";
import LiveSearch from "@/components/LiveSearch";
import { query } from "@/lib/db";
import { PageHead, fmtDate } from "@/components/ui";
import PeriodSelect from "@/components/PeriodSelect";
import AsOfBar from "@/components/AsOfBar";
import { resolvePeriod } from "@/lib/period";
import { ensureRollerNotes } from "@/lib/jobworkNotes";
import { uploadStatus } from "@/lib/jobworkSheets";

export const dynamic = "force-dynamic";
type SP = Promise<Record<string, string | undefined>>;
const short = (d: string | null) => (d ? fmtDate(d).replace(/ 20(\d\d)$/, " ’$1") : "—");
const UNITS = ["Ahmedabad", "Ghaziabad"];

interface Row { dead: boolean; code: string | null; units: string | null; note: string | null; cid: number | null; party: string; in_tally: boolean | null; challans: number; open_challans: number; qin: number; qout: number; pending: number; oldest: string | null; days: number | null; ready_n: number; notes_n: number }

export default async function Jobwork({ searchParams }: { searchParams: SP }) {
  const sp = await searchParams;
  const q = (sp.q ?? "").trim();
  const unit = UNITS.includes(sp.unit ?? "") ? sp.unit! : "";
  const months = (sp.months ?? "").split(",").filter((x) => /^\d{4}-\d{2}$/.test(x));
  const period = resolvePeriod(months.length ? "ms" : sp.period ?? "all", new Date(), { from: sp.pf, to: sp.pt, months });
  const show = sp.show === "all" ? "all" : sp.show === "ready" ? "ready" : "pending";
  await ensureRollerNotes();
  const sort = sp.sort === "name" ? "name" : sp.sort === "pending" ? "pending" : "oldest";

  // one row per roller with how many are still inside; everything below is counted from this
  const base = `
    WITH r AS (
      SELECT jc.id AS jc_id, jc.client_id, COALESCE(c.name, jc.party_name) AS party, c.in_tally, jc.jw_remark, COALESCE(jc.party_code, c.party_code) AS party_code, jc.unit, (COALESCE(jc.jw_remark,'') ~* 'closed|dad|dead') AS dead, ro.qty_in, ro.ready, ro.note,
             COALESCE((SELECT sum(l.qty_out) FROM jw_dispatch_lines l WHERE l.roller_id=ro.id),0)::int AS qty_out, COALESCE(ro.in_date, jc.challan_in_date) AS in_date
      FROM jobcard_rollers ro JOIN jobcards jc ON jc.id=ro.jobcard_id LEFT JOIN clients c ON c.id=jc.client_id
      WHERE ($1='' OR name_match(COALESCE(c.name, jc.party_name), '%'||$1||'%') OR jc.challan_in_no ILIKE '%'||$1||'%' OR ro.roller_job_no ILIKE '%'||$1||'%' OR EXISTS (SELECT 1 FROM jw_dispatch_lines xl JOIN jw_dispatches xd ON xd.id=xl.dispatch_id WHERE xl.roller_id=ro.id AND xd.challan_out_no ILIKE '%'||$1||'%')) AND ($2='' OR jc.unit=$2)
        AND ($3::date IS NULL OR COALESCE(ro.in_date, jc.challan_in_date) >= $3::date) AND ($4::date IS NULL OR COALESCE(ro.in_date, jc.challan_in_date) <= $4::date)
        AND ($5::text[] IS NULL OR to_char(COALESCE(ro.in_date, jc.challan_in_date),'YYYY-MM') = ANY($5::text[])))
    SELECT client_id AS cid, party, dead, max(party_code) AS code, string_agg(DISTINCT unit, ' + ') AS units, max(jw_remark) AS note, bool_or(in_tally) AS in_tally, count(DISTINCT jc_id)::int AS challans,
           count(DISTINCT jc_id) FILTER (WHERE qty_in>qty_out)::int AS open_challans,
           sum(qty_in)::int AS qin, sum(qty_out)::int AS qout, sum(qty_in-qty_out)::int AS pending,
           min(in_date) FILTER (WHERE qty_in>qty_out)::text AS oldest,
           (current_date - min(in_date) FILTER (WHERE qty_in>qty_out))::int AS days,
           COALESCE(sum(CASE WHEN ready AND qty_in>qty_out THEN qty_in-qty_out ELSE 0 END),0)::int AS ready_n, (count(*) FILTER (WHERE COALESCE(note,'')<>''))::int AS notes_n
    FROM r GROUP BY client_id, party, dead`;
  let rows = await query<Row>(base, [q, unit, period.from, period.to, months.length ? months : null]);
  // Mohit's notes "P CLOSED" and "DAD ROLL" mean the rollers are no longer wanted back / the party is not asking for them:
  // they are kept, tagged and listed last, and can be viewed on their own or with everything else
  const view = sp.view === "dead" ? "dead" : sp.view === "all" ? "all" : "active";
  const isDead = (x: Row) => x.dead;
  const cards = await query<{ k: string; jc: number; no: string | null; d: string | null; unit: string | null; qin: number; qout: number; days: number | null; names: string | null }>(
    `SELECT COALESCE(jc.client_id::text, jc.party_name) || '|' || (COALESCE(jc.jw_remark,'') ~* 'closed|dad|dead')::text AS k, jc.id AS jc, jc.challan_in_no AS no, jc.challan_in_date::text AS d, jc.unit,
            sum(ro.qty_in)::int AS qin, sum(COALESCE((SELECT sum(l.qty_out) FROM jw_dispatch_lines l WHERE l.roller_id=ro.id),0))::int AS qout,
            (current_date - min(COALESCE(ro.in_date, jc.challan_in_date)))::int AS days,
            string_agg(COALESCE(ro.roll_name,'?') || ' x' || ro.qty_in || COALESCE(' [job ' || ro.roller_job_no || ']', ''), ', ' ORDER BY ro.line_no) AS names
     FROM jobcard_rollers ro JOIN jobcards jc ON jc.id=ro.jobcard_id LEFT JOIN clients c ON c.id=jc.client_id
     WHERE ($1='' OR name_match(COALESCE(c.name, jc.party_name), '%'||$1||'%') OR jc.challan_in_no ILIKE '%'||$1||'%' OR ro.roller_job_no ILIKE '%'||$1||'%' OR EXISTS (SELECT 1 FROM jw_dispatch_lines xl JOIN jw_dispatches xd ON xd.id=xl.dispatch_id WHERE xl.roller_id=ro.id AND xd.challan_out_no ILIKE '%'||$1||'%')) AND ($2='' OR jc.unit=$2)
       AND ($3::date IS NULL OR COALESCE(ro.in_date, jc.challan_in_date) >= $3::date) AND ($4::date IS NULL OR COALESCE(ro.in_date, jc.challan_in_date) <= $4::date)
       AND ($5::text[] IS NULL OR to_char(COALESCE(ro.in_date, jc.challan_in_date),'YYYY-MM') = ANY($5::text[]))
     GROUP BY jc.id, jc.client_id, jc.party_name, jc.challan_in_no, jc.challan_in_date, jc.unit, jc.jw_remark ORDER BY jc.challan_in_date NULLS LAST, jc.id`, [q, unit, period.from, period.to, months.length ? months : null]);
  const byCo = new Map<string, typeof cards>(); for (const c of cards) byCo.set(c.k, [...(byCo.get(c.k) ?? []), c]);
  const unitCounts = await query<{ unit: string; pending: number }>(
    `SELECT jc.unit, sum(ro.qty_in - COALESCE((SELECT sum(l.qty_out) FROM jw_dispatch_lines l WHERE l.roller_id=ro.id),0))::int AS pending
     FROM jobcard_rollers ro JOIN jobcards jc ON jc.id=ro.jobcard_id LEFT JOIN clients c ON c.id=jc.client_id
     WHERE ($1='' OR name_match(COALESCE(c.name, jc.party_name), '%'||$1||'%') OR jc.challan_in_no ILIKE '%'||$1||'%' OR ro.roller_job_no ILIKE '%'||$1||'%' OR EXISTS (SELECT 1 FROM jw_dispatch_lines xl JOIN jw_dispatches xd ON xd.id=xl.dispatch_id WHERE xl.roller_id=ro.id AND xd.challan_out_no ILIKE '%'||$1||'%')) AND ($2='all' OR (($2='dead') = (COALESCE(jc.jw_remark,'') ~* 'closed|dad|dead')))
       AND ($3::date IS NULL OR COALESCE(ro.in_date, jc.challan_in_date) >= $3::date) AND ($4::date IS NULL OR COALESCE(ro.in_date, jc.challan_in_date) <= $4::date)
       AND ($5::text[] IS NULL OR to_char(COALESCE(ro.in_date, jc.challan_in_date),'YYYY-MM') = ANY($5::text[]))
     GROUP BY jc.unit`, [q, view, period.from, period.to, months.length ? months : null]);
  const deadN = rows.filter((x) => isDead(x) && x.pending > 0).length;
  const deadRollers = rows.filter((x) => isDead(x)).reduce((a, x) => a + x.pending, 0);
  if (view !== "all") rows = rows.filter((x) => isDead(x) === (view === "dead"));
  const tot = rows.reduce((a, r) => ({ qin: a.qin + r.qin, qout: a.qout + r.qout, pending: a.pending + r.pending, parties: a.parties + (r.pending > 0 ? 1 : 0) }), { qin: 0, qout: 0, pending: 0, parties: 0 });
  const allRows = rows;
  const readyTot = allRows.reduce((a, x) => a + x.ready_n, 0);
  if (show === "pending") rows = rows.filter((r) => r.pending > 0);
  if (show === "ready") rows = rows.filter((r) => r.ready_n > 0);
  const lastIfDead = (f: (a: Row, b: Row) => number) => (a: Row, b: Row) => Number(isDead(a)) - Number(isDead(b)) || f(a, b);
  rows.sort(lastIfDead(sort === "name" ? (a, b) => a.party.localeCompare(b.party) : sort === "pending" ? (a, b) => b.pending - a.pending : (a, b) => (a.oldest ?? "9999").localeCompare(b.oldest ?? "9999")));
  const oldest = allRows.filter((r) => r.oldest).sort((a, b) => a.oldest!.localeCompare(b.oldest!))[0];
  const pkeys: Record<string, string> = { ...(months.length ? { months: months.join(",") } : sp.period ? { period: sp.period } : {}), ...(sp.pf ? { pf: sp.pf } : {}), ...(sp.pt ? { pt: sp.pt } : {}) };
  const clean = (o: Record<string, string>) => new URLSearchParams(Object.fromEntries(Object.entries(o).filter(([, v]) => v !== ""))).toString();
  const href = (o: Record<string, string>) => `/jobwork?${clean({ ...(unit ? { unit } : {}), show, sort, ...(q ? { q } : {}), ...(view !== "active" ? { view } : {}), ...pkeys, ...o })}`;
  const chip = (on: boolean) => `rounded-full border px-3 py-1 text-[13px] font-medium ${on ? "border-stone-900 bg-stone-900 text-white" : "border-stone-300 bg-white text-stone-800 hover:border-stone-600"}`;
  const to = (r: Row, show2: string) => (r.cid ? `/jobwork/${r.cid}?${clean({ show: show2, ...(unit ? { unit } : {}), ...pkeys })}` : `/jobwork/0?${clean({ party: r.party, show: show2, ...(unit ? { unit } : {}), ...pkeys })}`);
  const waitTxt = (d: number | null | undefined) => { if (d == null) return "—"; if (d < 30) return `${d} d`; const m = Math.floor(d / 30.4); const age = m >= 12 ? `${Math.floor(m / 12)} yr${m % 12 ? ` ${m % 12} mo` : ""}` : `${m} mo`; return `${age} · ${d} d`; };
  const cl = (r: Row, jc: number, sh: string) => `${r.cid ? `/jobwork/${r.cid}` : "/jobwork/0"}?${clean({ show: sh, open: String(jc), ...(r.cid ? {} : { party: r.party }), ...(unit ? { unit } : {}), ...pkeys })}`;
  const num = "tabular-nums font-semibold hover:underline";

  // "data as of": the latest receive or dispatch DATE that makes sense (a date in the future is a typing slip and is ignored), and when anything was last entered
  const sheets = await uploadStatus();
  const asOfRow = (await query<{ d: string | null; made: string | null; age: number | null }>(
    `SELECT (SELECT max(d) FROM (SELECT challan_in_date AS d FROM jobcards UNION ALL SELECT received_on FROM jobcards UNION ALL SELECT out_date FROM jw_dispatches) x WHERE d <= current_date)::text AS d,
            (SELECT max(m) FROM (SELECT created_at AS m FROM jobcards UNION ALL SELECT created_at FROM jw_dispatches) y)::text AS made,
            (current_date - (SELECT max(d) FROM (SELECT challan_in_date AS d FROM jobcards UNION ALL SELECT received_on FROM jobcards UNION ALL SELECT out_date FROM jw_dispatches) z WHERE d <= current_date))::int AS age`))[0];

  return (
    <>
      <PageHead title="Jobwork" sub="Rollers that came in for grinding, recoating or repair, and which are still inside. Every number opens the rollers behind it."
        right={<div className="flex flex-wrap gap-2"><Link href="/jobwork/upload" className="rounded-md border border-stone-300 bg-white px-3 py-1.5 text-sm font-semibold hover:border-stone-600">⬆ Upload sheets</Link><Link href="/desk/challan/new" className="rounded-md bg-red-600 px-3 py-1.5 text-sm font-semibold text-white hover:bg-red-700">+ Receive rollers</Link><Link href="/jobwork/dispatch" className="rounded-md border border-stone-300 bg-white px-3 py-1.5 text-sm font-semibold hover:border-stone-600">Dispatch rollers</Link></div>} />

      {(() => {
        const when = (iso: string | null) => (iso ? new Date(iso).toLocaleString("en-IN", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit", hour12: true, timeZone: "Asia/Kolkata" }) : "—");
        const latest = [asOfRow?.made ?? null, ...sheets.map((x) => x.at)].filter((x): x is string => !!x).map((x) => new Date(x).getTime()).sort((a, b) => b - a)[0];
        return (<>
          <AsOfBar updatedAt={latest ? new Date(latest).toISOString() : null} />
          <p className="-mt-2 mb-3 text-[12px] text-stone-500">{sheets.map((x, i) => <span key={x.unit}>{i ? " · " : "Sheets loaded: "}{x.unit} <b className="text-stone-700">{when(x.at)}</b></span>)}</p>
        </>);
      })()}

      {/* one row of filters: unit, period (by the date the rollers came in), what to show, how to sort, search */}
      <div className="mb-3 flex flex-wrap items-center gap-x-4 gap-y-2 rounded-xl border border-stone-200 bg-white px-3 py-2">
        <div className="flex flex-wrap items-center gap-2">
        <Link href={href({ unit: "" })} className={chip(!unit)}>All</Link>
        {UNITS.map((u) => { const c = unitCounts.find((x) => x.unit === u); return <Link key={u} href={href({ unit: u })} className={chip(unit === u)}>{u}{c ? <b className="ml-1.5 tabular-nums">{c.pending}</b> : <span className="ml-1.5 text-stone-400">–</span>}</Link>; })}
        </div>
        <div className="flex items-center gap-2" title="The period is by the date the rollers came in">
        {(() => {
          const presets: [string, string][] = [["all", "All time"], ["m0", "This month"], ["m1", "Last month"], ["d30", "Last 30 days"], ["d90", "Last 90 days"], ["fy0", "This FY"]];
          const hrefs = Object.fromEntries(presets.map(([k]) => [k, `/jobwork?${clean({ ...(unit ? { unit } : {}), show, sort, ...(q ? { q } : {}), period: k })}`]));
          const hidden = Object.entries({ ...(unit ? { unit } : {}), show, sort, ...(q ? { q } : {}) }).filter(([, v]) => v) as [string, string][];
          const now = new Date();
          const monthList = Array.from({ length: 72 }, (_, i) => { const d = new Date(now.getFullYear(), now.getMonth() - i, 1); return { v: `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`, l: d.toLocaleDateString("en-GB", { month: "short", year: "numeric" }) }; });
          return <PeriodSelect path="/jobwork" label={period.label} presets={presets} hrefs={hrefs} hidden={hidden} months={months} monthList={monthList} pf={sp.pf ?? ""} pt={sp.pt ?? ""} />;
        })()}
        </div>
        <div className="h-0 basis-full" />{/* second line: show, sort and search */}
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="text-[11px] font-bold uppercase tracking-wide text-stone-500">Show</span>
          <span className="inline-flex overflow-hidden rounded-lg border border-stone-300 text-[13px] font-medium">
            <Link href={href({ show: "pending" })} className={`px-3 py-1 ${show === "pending" ? "bg-stone-900 text-white" : "bg-white text-stone-800 hover:bg-stone-50"}`}>Pending</Link>
            <Link href={href({ show: "all" })} className={`border-l border-stone-300 px-3 py-1 ${show === "all" ? "bg-stone-900 text-white" : "bg-white text-stone-800 hover:bg-stone-50"}`}>All companies</Link>
            <Link href={href({ show: "ready" })} className={`border-l border-stone-300 px-3 py-1 ${show === "ready" ? "bg-emerald-700 text-white" : "bg-white text-emerald-800 hover:bg-emerald-50"}`}>Ready to go{readyTot ? ` · ${readyTot}` : ""}</Link>
          </span>
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="text-[11px] font-bold uppercase tracking-wide text-stone-500">Sort by</span>
          <span className="inline-flex overflow-hidden rounded-lg border border-stone-300 text-[13px] font-medium">
            <Link href={href({ sort: "oldest" })} className={`px-3 py-1 ${sort === "oldest" ? "bg-stone-900 text-white" : "bg-white text-stone-800 hover:bg-stone-50"}`}>Longest waiting</Link>
            <Link href={href({ sort: "pending" })} className={`border-l border-stone-300 px-3 py-1 ${sort === "pending" ? "bg-stone-900 text-white" : "bg-white text-stone-800 hover:bg-stone-50"}`}>Most pending</Link>
            <Link href={href({ sort: "name" })} className={`border-l border-stone-300 px-3 py-1 ${sort === "name" ? "bg-stone-900 text-white" : "bg-white text-stone-800 hover:bg-stone-50"}`}>A–Z</Link>
          </span>
        </div>
        {view !== "active" && <Link href={href({ view: "" })} className="rounded-lg bg-amber-100 px-3 py-1 text-[13px] font-semibold text-amber-900">Viewing {view === "dead" ? "not-claimed rollers" : "everything"} · back to the normal list ✕</Link>}
        <form method="get" action="/jobwork" className="flex w-full items-center gap-1.5 text-[13px] sm:ml-auto sm:w-auto">
          <input type="hidden" name="show" value={show} /><input type="hidden" name="sort" value={sort} />{unit && <input type="hidden" name="unit" value={unit} />}{view !== "active" && <input type="hidden" name="view" value={view} />}
          <LiveSearch name="q" defaultValue={q} placeholder="Search a company…" className="w-full min-w-0 flex-1 rounded-lg border border-stone-300 bg-white px-2.5 py-1.5 sm:w-56 sm:flex-none" />
          <button className="rounded-lg border border-stone-300 bg-white px-3 py-1 font-semibold hover:border-stone-600">Search</button>
        </form>
      </div>

      <div className="mb-3 grid grid-cols-2 gap-2 sm:grid-cols-4">
        <Link href={href({ show: "pending", sort: "pending" })} className="rounded-xl border border-stone-300 bg-white px-4 py-2.5 hover:border-red-400"><div className="text-[11px] font-bold uppercase tracking-wide text-stone-600">Rollers pending</div><div className="text-2xl font-semibold tabular-nums text-red-700">{tot.pending}</div>{readyTot > 0 && <div className="text-[11px] font-semibold text-emerald-800">{readyTot} of them ready to go</div>}{view === "active" && deadRollers > 0 && <div className="text-[11px] text-stone-600">+ {deadRollers} not claimed (listed separately)</div>}</Link>
        <Link href={href({ show: "pending", sort: "oldest" })} className="rounded-xl border border-stone-300 bg-white px-4 py-2.5 hover:border-red-400"><div className="text-[11px] font-bold uppercase tracking-wide text-stone-600">Companies waiting</div><div className="text-2xl font-semibold tabular-nums text-stone-900">{tot.parties}</div></Link>
        <Link href={href({ show: "all", sort: "name" })} className="rounded-xl border border-stone-300 bg-white px-4 py-2.5 hover:border-red-400"><div className="text-[11px] font-bold uppercase tracking-wide text-stone-600">Rollers in, all time</div><div className="text-2xl font-semibold tabular-nums text-stone-700">{tot.qin}</div><div className="text-[11px] text-stone-600">{tot.qout} sent out</div></Link>
        {oldest ? <Link href={to(oldest, "pending")} className="rounded-xl border border-stone-300 bg-white px-4 py-2.5 hover:border-red-400"><div className="text-[11px] font-bold uppercase tracking-wide text-stone-600">Oldest waiting</div><div className="whitespace-nowrap text-xl font-semibold tabular-nums text-amber-700">{waitTxt(oldest.days)}</div><div className="truncate text-[11px] text-stone-600">{oldest.party} · {short(oldest.oldest)}</div></Link>
          : <div className="rounded-xl border border-stone-300 bg-white px-4 py-2.5"><div className="text-[11px] font-bold uppercase tracking-wide text-stone-600">Oldest waiting</div><div className="text-2xl font-semibold text-stone-400">—</div></div>}
      </div>

      {/* phone and small tablet: a card per company (the wide table below is for laptop and bigger) */}
      <div className="grid items-start gap-2 md:grid-cols-2 xl:hidden">
        {rows.length === 0 && <p className="md:col-span-2 rounded-xl border border-stone-300 bg-white px-3 py-6 text-center text-stone-600">Nothing here.</p>}
        {rows.map((r) => (
          <div key={`m-${r.cid}-${r.party}-${r.dead}`} className={`rounded-xl border border-stone-300 bg-white p-3 ${isDead(r) ? "opacity-70" : ""}`}>
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <Link href={to(r, "pending")} className="block break-words text-[15px] font-semibold leading-snug text-stone-950">{r.party}</Link>
                <div className="mt-1 flex flex-wrap items-center gap-1.5 text-[11px] text-stone-600">
                  {r.units ? <span>{r.units === "Ahmedabad + Ghaziabad" ? "Both units" : r.units}</span> : null}
                  {r.code ? <span>· {r.code}</span> : null}
                  {r.in_tally === null ? null : <span className={`rounded px-1 text-[9px] font-bold ${r.in_tally ? "bg-emerald-100 text-emerald-900" : "bg-sky-100 text-sky-900"}`}>{r.in_tally ? "CLIENT" : "LEAD"}</span>}
                  {r.note && <span className="rounded bg-stone-300 px-1 text-[9px] font-bold text-stone-800">{isDead(r) ? `NOT CLAIMED · ${r.note}` : r.note}</span>}
                  {!r.cid && <span className="rounded bg-amber-100 px-1 text-[9px] font-bold text-amber-900">NOT MATCHED TO A COMPANY</span>}
                  {r.ready_n > 0 && <span className="rounded bg-emerald-600 px-1.5 text-[10px] font-bold text-white">{r.ready_n} READY</span>}
                  {r.notes_n > 0 && <span className="rounded bg-sky-100 px-1.5 text-[10px] font-bold text-sky-900">📝 {r.notes_n}</span>}
                  {r.cid ? <Link href={`/clients/${r.cid}`} className="font-semibold text-stone-500 underline">profile ↗</Link> : null}
                </div>
              </div>
              <Link href={to(r, "pending")} className="shrink-0 text-right">
                <div className={`text-2xl font-semibold leading-none tabular-nums ${r.pending ? "text-red-700" : "text-stone-400"}`}>{r.pending}</div>
                <div className="mt-0.5 text-[10px] font-bold uppercase tracking-wide text-stone-500">pending</div>
              </Link>
            </div>
            <div className="mt-2 grid grid-cols-3 gap-2 border-t border-stone-100 pt-2 text-[12px]">
              <Link href={to(r, "all")} className="block"><div className="text-[10px] font-bold uppercase tracking-wide text-stone-500">In</div><div className="font-semibold tabular-nums">{r.qin}</div></Link>
              <Link href={to(r, "out")} className="block"><div className="text-[10px] font-bold uppercase tracking-wide text-stone-500">Out</div><div className="font-semibold tabular-nums">{r.qout}</div></Link>
              <Link href={to(r, "pending")} className="block"><div className="text-[10px] font-bold uppercase tracking-wide text-stone-500">Waiting</div><div className={`font-semibold tabular-nums ${r.days && r.days > 60 ? "text-red-700" : r.days && r.days > 30 ? "text-amber-700" : ""}`}>{waitTxt(r.days)}</div></Link>
            </div>
            {r.oldest ? <p className="mt-1 text-[11px] text-stone-500">Oldest pending since <b className="text-stone-700">{short(r.oldest)}</b></p> : null}
            {(byCo.get(`${r.cid ? String(r.cid) : r.party}|${r.dead}`) ?? []).filter((c) => show === "all" || c.qin > c.qout).length > 0 && (
              <details className="mt-2 rounded-lg bg-stone-50" open={rows.length === 1}>
                <summary className="cursor-pointer select-none px-2.5 py-2 text-[12.5px] font-semibold text-stone-800">Challans ({r.open_challans} open of {r.challans})</summary>
                <div className="divide-y divide-stone-200/70 px-2.5 pb-1">
                  {(byCo.get(`${r.cid ? String(r.cid) : r.party}|${r.dead}`) ?? []).filter((c) => show === "all" || c.qin > c.qout).map((c) => (
                    <Link key={c.jc} href={cl(r, c.jc, "all")} className="block py-2 text-[12.5px]">
                      <div className="flex items-baseline justify-between gap-2"><b className="text-stone-900">{c.no || "—"}</b><span className="text-stone-600">{short(c.d)} · {c.unit}</span></div>
                      {c.names ? <div className="mt-0.5 line-clamp-2 text-stone-600">{c.names}</div> : null}
                      <div className="mt-0.5 tabular-nums text-stone-700">In {c.qin} · Out {c.qout} · <b className={c.qin > c.qout ? "text-red-700" : "text-stone-400"}>Pending {c.qin - c.qout}</b>{c.qin > c.qout && c.days ? <span className={c.days > 60 ? " font-semibold text-red-700" : ""}> · waiting {waitTxt(c.days)}</span> : null}</div>
                    </Link>
                  ))}
                </div>
              </details>
            )}
          </div>
        ))}
        {rows.length > 0 && (
          <div className="rounded-xl border-2 border-stone-300 bg-stone-50 px-3 py-2 text-[13px] font-bold md:col-span-2">
            Total · {rows.length} companies · In {rows.reduce((a, x) => a + x.qin, 0)} · Out {rows.reduce((a, x) => a + x.qout, 0)} · <span className="text-red-700">Pending {rows.reduce((a, x) => a + x.pending, 0)}</span>
          </div>
        )}
      </div>

      <div className="hidden overflow-x-auto rounded-xl border border-stone-300 bg-white xl:block">
        <table className="w-full min-w-[1080px] table-fixed text-[13px]">
          <colgroup><col className="w-14" /><col /><col className="w-24" /><col className="w-32" /><col className="w-24" /><col className="w-14" /><col className="w-20" /><col className="w-36" /><col className="w-40" /></colgroup>
          <thead className="bg-stone-50 text-[10px] uppercase tracking-wider text-stone-600">
            <tr><th className="px-3 py-2 text-left">Code</th><th className="px-2 text-left">Company</th><th className="px-2 text-left">Unit</th><th className="px-2 text-right" title="Open the arrow to see its challans">Challans open</th><th className="px-2 text-right">Rollers in</th><th className="px-2 text-right">Out</th><th className="px-2 text-right">Pending</th><th className="px-3 text-left">Oldest pending since</th><th className="px-2 text-right">Waiting</th></tr>
          </thead>
          {rows.length === 0 ? null : null}
            {rows.map((r) => (
              <tbody key={`${r.cid}-${r.party}-${r.dead}`} className="group border-t border-stone-100">
              <tr className={`hover:bg-stone-50 ${isDead(r) ? "opacity-70" : ""}`}>
                <td className="px-3 py-1.5 tabular-nums">{r.code ? <Link href={to(r, "pending")} className="text-stone-500 hover:text-red-700 hover:underline">{r.code}</Link> : null}</td><td className="px-2 py-1.5"><Link href={to(r, "pending")} className="font-medium text-stone-950 hover:text-red-700">{r.party}</Link>{r.cid ? <Link href={`/clients/${r.cid}`} className="ml-1.5 text-[11px] font-semibold text-stone-400 hover:text-red-700" title="Open the full company page: health, industry, enquiries, quotations, invoices">profile ↗</Link> : null}{r.in_tally === null ? null : <span className={`ml-1.5 rounded px-1 text-[9px] font-bold ${r.in_tally ? "bg-emerald-100 text-emerald-900" : "bg-sky-100 text-sky-900"}`}>{r.in_tally ? "CLIENT" : "LEAD"}</span>}{r.note && <span className="ml-1.5 rounded bg-stone-300 px-1 text-[9px] font-bold text-stone-800" title="Rollers not being claimed back">{isDead(r) ? `NOT CLAIMED · ${r.note}` : r.note}</span>}{!r.cid && <span className="ml-1.5 rounded bg-amber-100 px-1 text-[9px] font-bold text-amber-900">NOT MATCHED TO A COMPANY</span>}{r.ready_n > 0 && <Link href={to(r, "pending")} className="ml-1.5 rounded bg-emerald-600 px-1.5 text-[10px] font-bold text-white" title="Rollers marked ready for dispatch">{r.ready_n} READY</Link>}{r.notes_n > 0 && <Link href={to(r, "pending")} className="ml-1.5 rounded bg-sky-100 px-1.5 text-[10px] font-bold text-sky-900" title="Rollers with a note">📝 {r.notes_n}</Link>}</td>
                <td className="whitespace-nowrap px-2">{r.units === "Ahmedabad + Ghaziabad" ? <span className="text-stone-700">Both</span> : r.units ? <Link href={href({ unit: r.units })} className="text-stone-700 hover:text-red-700 hover:underline">{r.units}</Link> : null}</td>
                <td className="px-2"><div className="flex items-center justify-end gap-2"><label className="inline-flex h-6 w-6 shrink-0 cursor-pointer select-none items-center justify-center rounded border border-stone-300 bg-white text-[13px] text-stone-600 hover:border-red-400 hover:text-red-700 has-[:checked]:bg-stone-900 has-[:checked]:text-white" title="Show its challans and rollers"><input type="checkbox" defaultChecked={rows.length === 1} className="sr-only" /><span>▾</span></label><span className="inline-block w-16 whitespace-nowrap text-right tabular-nums"><Link href={to(r, "pending")} className={num}>{r.open_challans}</Link><Link href={to(r, "all")} className="text-stone-400 hover:underline"> / {r.challans}</Link></span></div></td>
                <td className="px-2 text-right"><Link href={to(r, "all")} className={num}>{r.qin}</Link></td>
                <td className="px-2 text-right"><Link href={to(r, "out")} className={num}>{r.qout}</Link></td>
                <td className="px-2 text-right"><Link href={to(r, "pending")} className={`${num} ${r.pending ? "text-red-700" : "text-stone-400"}`}>{r.pending}</Link></td>
                <td className="whitespace-nowrap px-3"><Link href={to(r, "pending")} className="hover:text-red-700 hover:underline">{short(r.oldest)}</Link></td>
                <td className={`whitespace-nowrap px-2 text-right tabular-nums ${r.days && r.days > 60 ? "font-semibold text-red-700" : r.days && r.days > 30 ? "text-amber-700" : ""}`}><Link href={to(r, "pending")} className="hover:underline">{waitTxt(r.days)}</Link></td>
              </tr>
              <tr className="hidden bg-stone-50/70 group-has-[:checked]:table-row">
                <td colSpan={9} className="px-3 pb-3 pt-1">
                  <table className="w-full table-fixed text-[12.5px]">
                    <colgroup><col className="w-20" /><col className="w-28" /><col className="w-28" /><col /><col className="w-16" /><col className="w-16" /><col className="w-20" /><col className="w-40" /></colgroup>
                    <thead className="text-[10px] uppercase tracking-wider text-stone-500"><tr><th className="py-1 pr-3 text-left">Client challan</th><th className="pr-3 text-left">Came in</th><th className="pr-3 text-left">Unit</th><th className="pr-3 text-left">Rollers on it</th><th className="px-2 text-right">In</th><th className="px-2 text-right">Out</th><th className="px-2 text-right">Pending</th><th className="px-2 text-right">Waiting</th></tr></thead>
                    <tbody>
                      {(byCo.get(`${r.cid ? String(r.cid) : r.party}|${r.dead}`) ?? []).filter((c) => show === "all" || c.qin > c.qout).map((c) => (
                        <tr key={c.jc} className="border-t border-stone-200/70">
                          <td className="py-1 pr-3 font-semibold"><Link href={`${r.cid ? `/jobwork/${r.cid}` : `/jobwork/0`}?${clean({ show: "all", open: String(c.jc), ...(r.cid ? {} : { party: r.party }), ...(unit ? { unit } : {}), ...pkeys })}`} className="text-stone-900 hover:text-red-700">{c.no || "—"}</Link></td>
                          <td className="whitespace-nowrap pr-3 text-stone-700">{short(c.d)}</td>
                          <td className="pr-3 text-stone-700">{c.unit}</td>
                          <td className="max-w-[26rem] truncate pr-3 text-stone-600" title={c.names ?? ""}>{c.names}</td>
                          <td className="px-2 text-right tabular-nums"><Link href={cl(r, c.jc, "all")} className="hover:underline">{c.qin}</Link></td><td className="px-2 text-right tabular-nums"><Link href={cl(r, c.jc, "out")} className="hover:underline">{c.qout}</Link></td>
                          <td className={`px-2 text-right font-semibold tabular-nums ${c.qin > c.qout ? "text-red-700" : "text-stone-400"}`}><Link href={cl(r, c.jc, "pending")} className="hover:underline">{c.qin - c.qout}</Link></td>
                          <td className={`px-2 text-right tabular-nums ${c.qin > c.qout && c.days && c.days > 60 ? "font-semibold text-red-700" : ""}`}>{c.qin > c.qout ? waitTxt(c.days) : ""}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </td>
              </tr>
              </tbody>
            ))}
            {rows.length === 0 && <tbody><tr><td colSpan={9} className="px-3 py-6 text-center text-stone-600">Nothing here.</td></tr></tbody>}
          {rows.length > 0 && (
            <tfoot className="border-t-2 border-stone-300 bg-stone-50 font-bold">
              <tr>
                <td className="px-3 py-2" colSpan={3}>Total · {rows.length} companies</td>
                <td className="px-2 text-right tabular-nums">{rows.reduce((a, x) => a + x.open_challans, 0)}<span className="font-normal text-stone-400"> / {rows.reduce((a, x) => a + x.challans, 0)}</span></td>
                <td className="px-2 text-right tabular-nums">{rows.reduce((a, x) => a + x.qin, 0)}</td>
                <td className="px-2 text-right tabular-nums">{rows.reduce((a, x) => a + x.qout, 0)}</td>
                <td className="px-2 text-right tabular-nums text-red-700">{rows.reduce((a, x) => a + x.pending, 0)}</td>
                <td /><td />
              </tr>
            </tfoot>
          )}
        </table>
      </div>
      {view === "active" && deadN > 0 && (
        <p className="mt-3 rounded-lg border border-stone-200 bg-white px-3 py-2 text-[12.5px] text-stone-700">
          Not shown above: <b>{deadRollers} rollers across {deadN} companies</b> that Mohit marked “P CLOSED” or “DAD ROLL” (not being claimed back).{" "}
          <Link href={href({ view: "dead" })} className="font-semibold text-red-700 underline">See them</Link> · <Link href={href({ view: "all" })} className="font-semibold text-red-700 underline">See everything together</Link>
        </p>
      )}
      <p className="mt-2 text-[12px] text-stone-600">Loaded from Mohit’s roller sheet; new entries made here are added to it. “Waiting” counts days since the oldest roller still inside came in.</p>
    </>
  );
}
