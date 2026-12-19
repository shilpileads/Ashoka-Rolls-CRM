import { notFound } from "next/navigation";
import CompanyManagerSelect from "@/components/CompanyManagerSelect";
import { companyCounts, parseDF } from "@/lib/desk";
import { companyJourney } from "@/lib/deskJourney";
import { companyProfile } from "@/lib/deskCompany";
import { listSalesManagers } from "@/lib/data";
import Journey from "@/components/desk/Journey";
import CompanyProfile, { CompanyKpis } from "@/components/desk/CompanyProfile";
import { FolderCard } from "@/components/desk/CompanyCards";
import FolderStrip from "@/components/desk/FolderStrip";
import { companyFolderCounts } from "@/lib/deskMore";
import { Crumbs } from "@/components/desk/ui";

export const dynamic = "force-dynamic";

export default async function CompanyFolder({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<Record<string, string | undefined>> }) {
  const id = parseInt((await params).id, 10);
  if (!Number.isInteger(id)) notFound();
  const sp = await searchParams; const f = parseDF(sp);
  const [c, p, managers, rows, fc] = await Promise.all([companyCounts(id), companyProfile(id), listSalesManagers(), companyJourney(id, f.n + 1), companyFolderCounts(id)]);
  if (!c || !p) notFound();
  const shown = rows.slice(0, f.n);
  // the one-line summary in the card heading: Client / Lead in colour, then the facts, with dark dots between them so it reads as points, not a sentence
  const facts = [p.state ?? p.addresses.map((a) => a.state).find(Boolean), p.market, p.industry].filter(Boolean) as string[];
  // the sales manager(s) of the company: the two set on it, else whoever handles most of its enquiries
  const nameOf = (mid: number | null) => (mid == null ? null : managers.find((m) => m.id === mid)?.name ?? null);
  const mgrNames = [nameOf(p.manager_id), nameOf(p.second_id)].filter(Boolean) as string[];
  if (!mgrNames.length) { const top = Object.entries(p.mgrMix ?? {}).filter(([k]) => k !== "none").sort((a, b) => b[1] - a[1])[0]?.[0]; const n = top ? nameOf(Number(top)) : null; if (n) mgrNames.push(n); }
  const dot = <span className="mx-2 text-[18px] font-black leading-none text-stone-900">·</span>;
  const summary = (
    <span className="inline-flex flex-wrap items-center">
      <span className={`rounded-full px-2.5 py-0.5 text-[12.5px] font-bold ${p.client ? "bg-emerald-100 text-emerald-900" : "bg-sky-100 text-sky-900"}`}>{p.client ? "Client" : "Lead"}</span>
      {facts.map((x) => <span key={x} className="inline-flex items-center">{dot}<span className="font-medium text-stone-800">{x}</span></span>)}
      {mgrNames.length ? <span className="inline-flex items-center">{dot}<span className="font-medium text-stone-800"><span className="text-stone-600">Sales manager:</span> <b className="text-stone-950">{mgrNames.join(" + ")}</b></span></span> : null}
    </span>
  );
  return (
    <>
      <Crumbs items={[{ label: "Home", href: "/desk" }, { label: "Companies", href: "/desk/companies" }, { label: p.name }]} />
      <div className="mb-10 mt-2 flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-stone-900">{p.name}{p.aka ? <span className="font-normal text-stone-500"> / {p.aka}</span> : null}</h1>
          {p.aliases.length ? <p className="mt-0.5 text-[13px] text-stone-600">Also known as: {p.aliases.join(" · ")}</p> : null}
        </div>
        {/* who looks after this company: always on view, chosen right here */}
        <div className="rounded-xl border border-stone-300 bg-white px-3 py-2">
          <div className="mb-1 text-[11px] font-bold uppercase tracking-wide text-stone-600">Sales manager</div>
          <CompanyManagerSelect clientId={p.id} company={p.name} current={p.manager_id} second={p.second_id} managers={managers.map((m) => ({ id: m.id, name: m.name }))} counts={p.mgrMix} total={p.mgrTotal} />
          {!p.manager_id && mgrNames.length ? <div className="text-[11.5px] text-stone-600">Most enquiries are with {mgrNames.join(" + ")}</div> : null}
        </div>
      </div>

      {/* the key numbers: always visible */}
      <CompanyKpis p={p} />

      {/* who they are, who to call: a card that opens (it opens by itself after a save, or when there is something to fix) */}
      <FolderCard title="Company and contact details" count={p.contacts.length ? `${p.contacts.length} contact${p.contacts.length > 1 ? "s" : ""}` : undefined} summary={summary} open={sp.saved === "1" || !!sp.err}>
        <CompanyProfile p={p} managers={managers.map((m) => ({ id: m.id, name: m.name }))} saved={sp.saved === "1"} err={sp.err} bare />
      </FolderCard>

      {/* the working view: open */}
      <FolderCard title="All enquiries and their journeys" count={c.ne}>
        <p className="mb-2 text-[13px] text-stone-600">One row per enquiry, newest first. The name of each step opens it; the words under it make, edit, revise or upload.</p>
        <Journey rows={shown} back={`/desk/companies/${id}`} />
        {rows.length > shown.length ? <div className="mt-3 text-center"><a href={`/desk/companies/${id}?n=${f.n + 20}`} className="rounded-lg border border-stone-300 bg-white px-3 py-1.5 text-[13px] font-semibold hover:border-red-400">Show more</a></div> : null}
      </FolderCard>

      <h2 className="mb-3 mt-10 text-[13px] font-bold uppercase tracking-wide text-stone-600">Folders of this company</h2>
      <FolderStrip id={id} c={fc} />
    </>
  );
}
