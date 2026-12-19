import Link from "@/components/NoPrefetchLink";
import LiveSearch from "@/components/LiveSearch";
import { Suspense } from "react";
import { JOURNEY_LABEL, countEnquiries, listClientsForPicker, listEnquiries, listSalesManagers, segmentOptions } from "@/lib/data";
import { industryOptions } from "@/lib/dashboardData";
import FilterBar from "@/components/FilterBar";
import { PageHead, StageBadge, fmtDate, inputCls, money, btnGhost, btnCls } from "@/components/ui";
import { STAGES, typeLabel } from "@/lib/stages";

type SP = Promise<Record<string, string | string[] | undefined>>;
const first = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) || undefined;
const many = (v: string | string[] | undefined) => (v === undefined ? [] : Array.isArray(v) ? v : [v]).filter(Boolean);
const PAGE = 50;

export default async function EnquiriesPage({ searchParams }: { searchParams: SP }) {
  const sp = await searchParams;
  const f = {
    q: first(sp.q), stage: first(sp.stage), status: first(sp.status), journey: first(sp.journey),
    overdue: first(sp.overdue), followup: first(sp.followup), lost: first(sp.lost), invoiced: first(sp.invoiced),
    from: first(sp.from), to: first(sp.to),
    location: many(sp.location), market: many(sp.market), industry: many(sp.industry),
    ctype: many(sp.ctype), type: many(sp.type), manager: many(sp.manager), jw: many(sp.jw), client: many(sp.client), tally: many(sp.tally).length ? many(sp.tally) : ["all"],
    bucket: many(sp.bucket),
  };
  const page = Math.max(1, parseInt(first(sp.page) ?? "1", 10) || 1);
  const filt = { ...f, overdue: !!f.overdue, followup: !!f.followup, invoiced: !!f.invoiced };
  const [rows, total, managers, seg, inds, clientList] = await Promise.all([
    listEnquiries({ ...filt, limit: PAGE, offset: (page - 1) * PAGE }),
    countEnquiries(filt),
    listSalesManagers(), segmentOptions(), industryOptions(), listClientsForPicker(),
  ]);

  const exportQs = new URLSearchParams();
  for (const [k, v] of Object.entries(f)) {
    if (Array.isArray(v)) v.forEach((x) => exportQs.append(k, x));
    else if (v) exportQs.set(k, v);
  }
  const pageHref = (n: number) => {
    const q = new URLSearchParams();
    for (const [k, v] of Object.entries(sp)) for (const x of Array.isArray(v) ? v : v ? [v] : []) if (k !== "page") q.append(k, x);
    q.set("page", String(n));
    return `/enquiries?${q.toString()}`;
  };
  const tags: string[] = [];
  if (f.status) tags.push(`status: ${f.status}`);
  if (f.journey) tags.push(JOURNEY_LABEL[f.journey] ?? f.journey);
  if (f.overdue) tags.push("quote overdue");
  if (f.followup) tags.push("follow-up due in 3 days");
  if (f.invoiced) tags.push("invoiced");
  if (f.lost) tags.push(`lost: ${f.lost}`);
  if (f.from) tags.push(`${f.from} to ${f.to ?? "today"}`);
  const keep = Object.entries(f).filter(([k, v]) => k !== "q" && k !== "stage" && v && (!Array.isArray(v) || v.length));

  return (
    <>
      <PageHead title="Enquiries" sub={`${total.toLocaleString("en-IN")} enquiries · showing ${(page - 1) * PAGE + 1}–${Math.min(total, page * PAGE)}`}
        right={<div className="flex gap-2"><a href={`/api/export?what=enquiries&${exportQs.toString()}`} className={btnGhost}>Download Excel</a><Link href="/newroll" className={btnCls}>+ New enquiry</Link></div>} />

      {tags.length > 0 && (
        <div className="mb-3 flex flex-wrap items-center gap-2 text-sm">
          <span className="text-stone-500">Showing:</span>
          {tags.map((t) => <span key={t} className="rounded-full bg-red-50 px-3 py-1 text-red-700">{t}</span>)}
          <Link href="/enquiries" className="text-red-700 underline">clear</Link>
        </div>
      )}

      <Suspense>
        <FilterBar defaultMode="all"
          basePath="/enquiries" showPeriod={false}
          periods={[]} locations={seg.locations} markets={seg.markets} ctypes={seg.ctypes}
          industries={inds.map((i) => i.v)} managers={managers.map((u) => ({ key: String(u.id), label: u.name }))} clients={clientList}
        />
      </Suspense>

      <form className="mb-4 flex flex-wrap gap-2 rounded-xl border border-stone-200 bg-white p-3">
        {keep.flatMap(([k, v]) => (Array.isArray(v) ? v : [v as string]).map((x) => <input key={`${k}-${x}`} type="hidden" name={k} value={x} />))}
        <LiveSearch name="q" defaultValue={f.q} placeholder="Search client / enquiry no / subject" className={`${inputCls} max-w-md flex-1`} />
        <select name="stage" defaultValue={f.stage ?? ""} className={inputCls + " !w-auto"}>
          <option value="">All stages</option>
          {STAGES.map((s) => <option key={s.key} value={s.key}>{s.label}</option>)}
        </select>
        <button className={btnCls}>Search</button>
      </form>

      <div className="overflow-x-auto rounded-xl border border-stone-200 bg-white shadow-sm">
        <table className="w-full min-w-[900px] text-sm">
          <thead className="bg-stone-50 text-left text-xs uppercase tracking-wide text-stone-500">
            <tr>
              <th className="p-3">Enquiry</th><th className="p-3">Client</th><th className="p-3">Type</th><th className="p-3">Date</th>
              <th className="p-3">Stage</th><th className="p-3">Manager</th><th className="p-3">Quote</th><th className="p-3 text-right">Value</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((e) => (
              <tr key={e.id} className="border-t border-stone-100 hover:bg-stone-50">
                <td className="p-3">
                  <Link href={`/enquiries/${e.id}`} className="font-medium text-red-700 hover:underline">Open</Link>
                  {e.subject && <div className="max-w-[260px] truncate text-xs text-stone-500">{e.subject}</div>}
                </td>
                <td className="p-3"><Link href={`/clients/${e.client_id}`} className="hover:text-red-700 hover:underline">{e.client_name}</Link></td>
                <td className="p-3">{typeLabel(e.enquiry_type)}{e.jobwork_types && <div className="text-xs text-stone-500">{e.jobwork_types}</div>}</td>
                <td className="p-3 whitespace-nowrap">{fmtDate(e.enquiry_date)}</td>
                <td className="p-3">
                  <Link href={`/enquiries?stage=${e.stage}`}><StageBadge stage={e.stage} /></Link>
                  {e.overdue && <div className="mt-0.5 text-[11px] font-medium text-red-600">quote overdue</div>}
                </td>
                <td className="p-3">{e.manager && e.sales_manager_id ? <Link href={`/enquiries?manager=${e.sales_manager_id}`} className="hover:text-red-700 hover:underline">{e.manager}</Link> : <span className="text-stone-400">Unassigned</span>}</td>
                <td className="p-3 text-xs">{e.last_quote_no ? <Link href={`/enquiries/${e.id}`} className="hover:text-red-700 hover:underline">{e.last_quote_no}</Link> : "—"}</td>
                <td className="p-3 text-right">{money(e.value)}</td>
              </tr>
            ))}
            {rows.length === 0 && <tr><td colSpan={8} className="p-8 text-center text-stone-400">No enquiries match. Record one with “+ New enquiry”.</td></tr>}
          </tbody>
        </table>
      </div>
      <div className="mt-3 flex items-center justify-between text-sm text-stone-600">
        <span>Page {page} of {Math.max(1, Math.ceil(total / PAGE))} · {PAGE} per page</span>
        <span className="flex gap-2">
          {page > 1 && <Link className={btnGhost} href={pageHref(page - 1)}>← Previous</Link>}
          {page * PAGE < total && <Link className={btnGhost} href={pageHref(page + 1)}>Next →</Link>}
        </span>
      </div>
    </>
  );
}
