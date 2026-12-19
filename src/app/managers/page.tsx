import Link from "@/components/NoPrefetchLink";
import { Suspense } from "react";
import { industryOptions, managerScorecard } from "@/lib/dashboardData";
import { listSalesManagers, segmentOptions } from "@/lib/data";
import { filterQuery, parseFilters } from "@/lib/filters";
import { periodOptions } from "@/lib/period";
import FilterBar from "@/components/FilterBar";
import { Card, PageHead, fmtDate, money } from "@/components/ui";

type SP = Promise<Record<string, string | string[] | undefined>>;

export default async function Managers({ searchParams }: { searchParams: SP }) {
  const sp = await searchParams;
  const { period, f } = parseFilters(sp);
  const [rows, seg, inds, mgrs] = await Promise.all([managerScorecard(f), segmentOptions(), industryOptions(), listSalesManagers()]);
  const q = filterQuery(period, f, ["manager"]);
  const keep = new URLSearchParams(Object.entries(sp).filter(([k, v]) => typeof v === "string" && k !== "manager") as [string, string][]).toString();
  const total = rows.reduce(
    (a, r) => ({ received: a.received + r.received, open: a.open + r.open, unquoted: a.unquoted + r.unquoted, overdue: a.overdue + r.overdue,
      quoted_value: a.quoted_value + r.quoted_value, won_n: a.won_n + r.won_n, won_value: a.won_value + r.won_value, invoiced: a.invoiced + r.invoiced, received_amt: a.received_amt + r.received_amt }),
    { received: 0, open: 0, unquoted: 0, overdue: 0, quoted_value: 0, won_n: 0, won_value: 0, invoiced: 0, received_amt: 0 },
  );
  const link = (id: number | null, extra = "") => {
    const n = new URLSearchParams(q);
    if (id) n.set("manager", String(id));
    return `/enquiries?${n.toString()}${extra ? "&" + extra : ""}`;
  };

  return (
    <>
      <PageHead title="Sales managers" sub={`${period.label}${period.from ? ` · ${fmtDate(period.from)} – ${fmtDate(period.to)}` : ""} · enquiries received in the period`} />
      <Suspense>
        <FilterBar basePath="/managers" periods={periodOptions()} locations={seg.locations} markets={seg.markets} ctypes={seg.ctypes}
          industries={inds.map((i) => i.v)} managers={mgrs.map((u) => ({ key: String(u.id), label: u.name }))} hideManager />
      </Suspense>

      <div className="overflow-x-auto rounded-xl border border-stone-200 bg-white shadow-sm">
        <table className="w-full min-w-[980px] text-sm">
          <thead className="bg-stone-50 text-left text-xs uppercase tracking-wide text-stone-500">
            <tr>
              <th className="p-3">Manager</th><th className="p-3 text-right">Received</th><th className="p-3 text-right">Open</th>
              <th className="p-3 text-right">Awaiting quote</th><th className="p-3 text-right">Overdue</th><th className="p-3 text-right">Avg days to quote</th>
              <th className="p-3 text-right">Quoted</th><th className="p-3 text-right">Orders won</th><th className="p-3 text-right">Conversion</th>
              <th className="p-3 text-right">Invoiced</th><th className="p-3 text-right">Received</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => {
              const base = Math.max(r.quoted_n, r.won_n);
              const conv = base > 0 ? Math.round((r.won_n / base) * 100) : null;
              return (
                <tr key={r.manager ?? "none"} className="border-t border-stone-100 hover:bg-stone-50">
                  <td className="p-3 font-medium">
                    {r.id ? <Link className="text-red-700 hover:underline" href={`/managers/${r.id}?${keep}`}>{r.manager}</Link> : <span className="text-stone-400">Unassigned</span>}
                  </td>
                  <td className="p-3 text-right"><Link className="hover:text-red-700" href={link(r.id)}>{r.received}</Link></td>
                  <td className="p-3 text-right"><Link className="hover:text-red-700" href={link(r.id, "status=open")}>{r.open}</Link></td>
                  <td className="p-3 text-right"><Link className="hover:text-red-700" href={link(r.id, "status=open&stage=enquiry")}>{r.unquoted}</Link></td>
                  <td className={`p-3 text-right ${r.overdue > 0 ? "font-semibold text-red-600" : ""}`}><Link href={link(r.id, "overdue=1")}>{r.overdue}</Link></td>
                  <td className="p-3 text-right">{r.avg_days_to_quote === null ? "—" : r.avg_days_to_quote.toFixed(1)}</td>
                  <td className="whitespace-nowrap p-3 text-right">{money(r.quoted_value)}</td>
                  <td className="whitespace-nowrap p-3 text-right font-medium"><Link href={link(r.id, "status=won")}>{r.won_n} · {money(r.won_value)}</Link></td>
                  <td className="p-3 text-right">{conv === null ? "—" : `${conv}%`}</td>
                  <td className="whitespace-nowrap p-3 text-right">{money(r.invoiced)}</td>
                  <td className="whitespace-nowrap p-3 text-right">{money(r.received_amt)}</td>
                </tr>
              );
            })}
            <tr className="border-t-2 border-stone-300 bg-stone-50 font-semibold">
              <td className="p-3">All managers</td><td className="p-3 text-right">{total.received}</td><td className="p-3 text-right">{total.open}</td>
              <td className="p-3 text-right">{total.unquoted}</td><td className="p-3 text-right">{total.overdue}</td><td className="p-3" />
              <td className="whitespace-nowrap p-3 text-right">{money(total.quoted_value)}</td>
              <td className="whitespace-nowrap p-3 text-right">{total.won_n} · {money(total.won_value)}</td><td className="p-3" />
              <td className="whitespace-nowrap p-3 text-right">{money(total.invoiced)}</td><td className="whitespace-nowrap p-3 text-right">{money(total.received_amt)}</td>
            </tr>
            {rows.length === 0 && <tr><td colSpan={11} className="p-8 text-center text-stone-400">Nothing in this view.</td></tr>}
          </tbody>
        </table>
      </div>

      <Card className="mt-4">
        <p className="text-sm text-stone-600">
          Click a manager to see their own page: their work queues (overdue quotes, awaiting quotation, follow-ups), their clients and their orders.
          Numbers cover enquiries <b>received</b> in the selected period; use the filters above to slice by location, market, industry or type.
        </p>
      </Card>
    </>
  );
}
