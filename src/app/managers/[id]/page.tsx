import Link from "@/components/NoPrefetchLink";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { dashboardFor, industryOptions, managerScorecard } from "@/lib/dashboardData";
import { listEnquiries, listSalesManagers, segmentOptions } from "@/lib/data";
import { filterQuery, parseFilters } from "@/lib/filters";
import { periodOptions } from "@/lib/period";
import { one, query } from "@/lib/db";
import FilterBar from "@/components/FilterBar";
import { Card, Kpi, PageHead, StageBadge, fmtDate, money } from "@/components/ui";

type SP = Promise<Record<string, string | string[] | undefined>>;

export default async function ManagerPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: SP }) {
  const id = parseInt((await params).id, 10);
  const sp = await searchParams;
  const u = await one<{ id: number; name: string }>("SELECT id, name FROM app_users WHERE id=$1", [id]);
  if (!u) notFound();

  const { period, f: f0 } = parseFilters(sp);
  const f = { ...f0, manager: [String(id)] };
  const [d, me, seg, inds, mgrs] = await Promise.all([
    dashboardFor(f), managerScorecard(f), segmentOptions(), industryOptions(), listSalesManagers(),
  ]);
  const mine = me.find((m) => m.id === id);
  const range = { from: period.from ?? undefined, to: period.to ?? undefined };
  const base = { manager: [String(id)], location: f.location, market: f.market, industry: f.industry, ctype: f.ctype, type: f.type, jw: f.jw, ...range };

  const [overdue, awaiting, followups, recentQuotes] = await Promise.all([
    listEnquiries({ ...base, overdue: true, limit: 8 }),
    listEnquiries({ ...base, status: "open", stage: "enquiry", limit: 8 }),
    listEnquiries({ ...base, followup: true, limit: 8 }),
    query<{ id: number; quote_no: string; revision: number; quote_date: string; status: string; subtotal: number; client: string }>(
      `SELECT q.id, q.quote_no, q.revision, q.quote_date::text AS quote_date, q.status, q.subtotal::float8 AS subtotal, c.name AS client
       FROM quotes q JOIN enquiries e ON e.id=q.enquiry_id JOIN clients c ON c.id=e.client_id
       WHERE e.sales_manager_id=$1 ORDER BY q.quote_date DESC, q.id DESC LIMIT 8`, [id]),
  ]);

  const qs = filterQuery(period, f).toString();
  const L = (extra: string) => `/enquiries?${qs}${extra ? "&" + extra : ""}`;
  const keep = new URLSearchParams(Object.entries(sp).filter(([k, v]) => typeof v === "string" && k !== "manager") as [string, string][]).toString();
  const c = d.counts;
  const baseN = mine ? Math.max(mine.quoted_n, mine.won_n) : 0;
  const conv = mine && baseN > 0 ? Math.round((mine.won_n / baseN) * 100) : null;

  const Queue = ({ title, rows, all }: { title: string; rows: typeof overdue; all: string }) => (
    <Card title={title} right={<Link href={all} className="text-xs font-medium text-red-700 hover:underline">View all &rarr;</Link>}>
      <div className="space-y-1.5 text-sm">
        {rows.map((e) => (
          <div key={e.id} className="flex items-center justify-between gap-2 border-t border-stone-100 pt-1.5 first:border-0">
            <Link className="whitespace-nowrap font-medium text-red-700 hover:underline" href={`/enquiries/${e.id}`}>Open</Link>
            <span className="min-w-0 flex-1 truncate text-stone-600">{e.client_name}</span>
            <span className="whitespace-nowrap text-xs text-stone-500">{fmtDate(e.enquiry_date)}</span>
          </div>
        ))}
        {rows.length === 0 && <div className="text-stone-400">Nothing here</div>}
      </div>
    </Card>
  );

  return (
    <>
      <PageHead
        title={u.name}
        sub={`Sales manager · ${period.label}${period.from ? ` · ${fmtDate(period.from)} – ${fmtDate(period.to)}` : ""}`}
        right={<Link href={`/managers?${keep}`} className="text-sm font-medium text-red-700 hover:underline">&larr; All managers</Link>}
      />
      <Suspense>
        <FilterBar basePath={`/managers/${id}`} periods={periodOptions()} locations={seg.locations} markets={seg.markets} ctypes={seg.ctypes}
          industries={inds.map((i) => i.v)} managers={mgrs.map((m) => ({ key: String(m.id), label: m.name }))} hideManager />
      </Suspense>

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-5">
        <Kpi label="Enquiries received" value={c.received} href={L("")} />
        <Kpi label="Open" value={c.open} href={L("status=open")} />
        <Kpi label="Awaiting quotation" value={c.unquoted} href={L("status=open&stage=enquiry")} />
        <Kpi label="Quote overdue" value={c.overdue} tone={c.overdue > 0 ? "text-red-600" : ""} href={L("overdue=1")} />
        <Kpi label="Avg days to quote" value={mine?.avg_days_to_quote == null ? "—" : mine.avg_days_to_quote.toFixed(1)} hint="enquiry → first quote" />
      </div>
      <div className="mt-3 grid grid-cols-2 gap-3 lg:grid-cols-5">
        <Kpi label="Quoted" value={money(d.quoted.v)} hint={`${d.quoted.n} enquiries`} href={L("stage=quoted")} />
        <Kpi label="Orders won" value={money(d.won.v)} hint={`${d.won.n} orders${conv !== null ? ` · ${conv}% conversion` : ""}`} href={L("status=won")} />
        <Kpi label="Invoiced" value={money(d.inv.v)} hint={`${d.inv.n} invoices`} href={L("invoiced=1")} />
        <Kpi label="Payments received" value={money(d.rec.v)} href={L("stage=paid")} />
        <Kpi label="Waiting for approval" value={d.pending} tone={d.pending > 0 ? "text-red-600" : ""} hint="with Mohit / MD" href="/approvals" />
      </div>

      <div className="mt-4 grid gap-4 lg:grid-cols-3">
        <Queue title="Overdue quotations" rows={overdue} all={L("overdue=1")} />
        <Queue title="Awaiting quotation" rows={awaiting} all={L("status=open&stage=enquiry")} />
        <Queue title="Follow-ups due (3 days)" rows={followups} all={L("followup=1")} />
      </div>

      <div className="mt-4 grid gap-4 lg:grid-cols-2">
        <Card title="Top clients" right={<span className="text-xs text-stone-500">{period.label}</span>}>
          <table className="w-full text-sm">
            <thead className="text-left text-xs text-stone-500"><tr><th className="pb-1">Client</th><th className="pb-1 text-right">Enq.</th><th className="pb-1 text-right">Quoted</th><th className="pb-1 text-right">Won</th></tr></thead>
            <tbody>
              {d.topClients.map((cl) => (
                <tr key={cl.id} className="border-t border-stone-100">
                  <td className="py-1.5"><Link className="text-red-700 hover:underline" href={`/clients/${cl.id}`}>{cl.name}</Link></td>
                  <td className="py-1.5 pl-2 text-right text-stone-500">{cl.n}</td>
                  <td className="whitespace-nowrap py-1.5 pl-2 text-right">{money(cl.quoted)}</td>
                  <td className="whitespace-nowrap py-1.5 pl-2 text-right font-medium">{cl.won_n > 0 ? `${cl.won_n} · ${money(cl.value)}` : "—"}</td>
                </tr>
              ))}
              {d.topClients.length === 0 && <tr><td className="py-3 text-stone-400" colSpan={4}>Nothing in this view</td></tr>}
            </tbody>
          </table>
        </Card>

        <Card title="Recent quotations" right={<Link href="/quotes" className="text-xs font-medium text-red-700 hover:underline">All quotations &rarr;</Link>}>
          <table className="w-full text-sm">
            <tbody>
              {recentQuotes.map((r) => (
                <tr key={r.id} className="border-t border-stone-100 first:border-0">
                  <td className="py-1.5"><Link className="font-medium text-red-700 hover:underline" href={`/quotes/${r.id}`}>{r.quote_no}{r.revision > 0 ? ` · Rev ${r.revision}` : ""}</Link>
                    <div className="max-w-[260px] truncate text-xs text-stone-500">{r.client}</div></td>
                  <td className="py-1.5 text-xs capitalize text-stone-500">{r.status.replace("_", " ")}</td>
                  <td className="whitespace-nowrap py-1.5 text-right">{money(r.subtotal)}</td>
                </tr>
              ))}
              {recentQuotes.length === 0 && <tr><td className="py-3 text-stone-400">No quotations yet</td></tr>}
            </tbody>
          </table>
        </Card>
      </div>

      <div className="mt-4 flex flex-wrap gap-2 text-xs text-stone-500">
        <StageBadge stage="enquiry" /><span>Pipeline stages for this manager:</span>
        {d.byStage.map((s) => <Link key={s.stage} href={L(`stage=${s.stage}`)} className="hover:text-red-700">{s.stage}: <b>{s.n}</b></Link>)}
      </div>
    </>
  );
}
