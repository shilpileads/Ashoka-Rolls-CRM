import { deskCompanies, deskCompanyOptions, parseDF } from "@/lib/desk";
import CompanyHeader from "@/components/desk/CompanyHeader";
import DeskFilters from "@/components/desk/DeskFilters";
import { FolderHead, moreHref } from "@/components/desk/folder";
import { Empty, More, Pill } from "@/components/desk/ui";
import Link from "@/components/NoPrefetchLink";

export const dynamic = "force-dynamic";

// the same columns under every company, so the eye can run down any one of them
const GRID = "md:grid md:grid-cols-[var(--cols)] md:items-center md:gap-x-4";
const HEAD = "text-[11px] font-bold uppercase tracking-wide text-stone-500";
const dash = <span className="text-stone-400">&mdash;</span>;

export default async function CompaniesFolder({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const sp = await searchParams; const f = parseDF(sp);
  const [all, options] = await Promise.all([deskCompanies(f, sp.orders), deskCompanyOptions()]); const rows = all.slice(0, f.n);
  return (
    <>
      <FolderHead f={{ ...f, company: null }} folder="Companies" sub="One folder per company: its enquiries, costing sheets, quotations, PIs and tax invoices." />
      <div className="mb-3 flex flex-wrap items-center gap-2">
        {([["", "All companies"], ["active", "With active orders"], ["dispatched", "With dispatched orders"], ["unchecked", "Orders not fully checked"]] as const).map(([v, l]) => (
          <Link key={v} href={v ? `/desk/companies?orders=${v}` : "/desk/companies"} className={`rounded-full border px-3.5 py-1.5 text-[13px] font-semibold ${(sp.orders ?? "") === v ? "border-stone-900 bg-stone-900 text-white" : "border-stone-300 bg-white text-stone-800 hover:border-red-400"}`}>{l}</Link>
        ))}
      </div>
      <DeskFilters placeholder="Search a company by name or city..." noWork noDate companyMode="open" />
      {rows.length === 0 ? <Empty>No company matches.</Empty> : (
        <div data-cols className="desk-cols overflow-x-auto rounded-xl border border-stone-300 bg-white shadow-[0_1px_2px_rgba(28,25,23,0.06)]">
          <div className="md:min-w-max">
          <CompanyHeader grid={GRID} options={options} />
          {rows.map((r) => (
            <Link key={r.id} href={`/desk/companies/${r.id}`} className={`block border-b border-stone-200 px-4 py-3 last:border-b-0 hover:bg-stone-50 ${GRID}`}>
              <div>
                <div className="text-[15.5px] font-semibold text-stone-900">{r.name}</div>
                {r.n_active || r.n_disp ? (
                  <div className="mt-0.5 flex flex-wrap gap-x-3 text-[12.5px] font-semibold">
                    {r.n_active ? <span className="text-amber-800">{r.n_active} active order{r.n_active > 1 ? "s" : ""}</span> : null}
                    {r.n_disp ? <span className="text-emerald-800">{r.n_disp} dispatched</span> : null}
                    {r.n_enq ? <span className={r.n_ok === r.n_enq ? "text-emerald-800" : "text-stone-600"}>checked {r.n_ok} of {r.n_enq}{r.n_ok === r.n_enq ? " ✓" : ""}</span> : null}
                  </div>
                ) : null}
              </div>
              <div className="mt-1 md:mt-0"><Pill tone={r.client ? "green" : "blue"}>{r.client ? "Client" : "Lead"}</Pill></div>
              <div className="text-[13.5px] text-stone-800"><span className={`${HEAD} mr-1 md:hidden`}>Manager</span>{r.manager ?? dash}</div>
              <div className="text-[13.5px] text-stone-800"><span className={`${HEAD} mr-1 md:hidden`}>Industry</span>{r.industry ?? dash}</div>
              <div className="text-[13.5px] text-stone-800"><span className={`${HEAD} mr-1 md:hidden`}>State</span>{r.state ?? dash}</div>
              <div className="text-[13.5px] text-stone-800"><span className={`${HEAD} mr-1 md:hidden`}>Market</span>{r.market ?? dash}</div>
              <div className="text-[13.5px] text-stone-800"><span className={`${HEAD} mr-1 md:hidden`}>Served from</span>{r.served ?? dash}</div>
            </Link>
          ))}
          </div>
        </div>
      )}
      <More shown={all.length} limit={f.n} href={moreHref("/desk/companies", sp, f.n + 50)} />
    </>
  );
}
