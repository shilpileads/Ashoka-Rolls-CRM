import Link from "next/link";
import { PageHead } from "@/components/ui";
import { findDuplicateCompanies } from "@/lib/dupCompanies";

export const dynamic = "force-dynamic";
type SP = Promise<Record<string, string | undefined>>;

/** Companies that look like the same business listed more than once. Review only: open a company and use "Same company listed twice?" on its page to merge. */
export default async function Duplicates({ searchParams }: { searchParams: SP }) {
  const sp = await searchParams;
  const { groups, companies } = await findDuplicateCompanies();
  const only = sp.only === "tally" ? "tally" : sp.only === "strong" ? "strong" : sp.only === "possible" ? "possible" : "";
  const shown = groups.filter((g) => (only === "tally" ? g.companies.some((c) => c.in_tally) && g.companies.some((c) => !c.in_tally) : only === "strong" ? g.strength === "strong" : only === "possible" ? g.strength === "possible" : true));
  const inGroups = new Set(groups.flatMap((g) => g.companies.map((c) => c.id))).size;
  const pill = (on: boolean) => `rounded-md border px-3 py-1 text-[12.5px] font-semibold ${on ? "border-red-600 bg-red-600 text-white" : "border-stone-300 bg-white text-stone-800 hover:bg-stone-50"}`;
  return (
    <>
      <PageHead title="Possible duplicate companies" sub={`${groups.length} groups · ${inGroups} of ${companies} companies look like the same business listed more than once`} />
      <div className="mb-3 flex flex-wrap items-center gap-2 text-[13px] text-black">
        <Link href="/clients/duplicates" className={pill(!only)}>All groups · {groups.length}</Link>
        <Link href="/clients/duplicates?only=tally" className={pill(only === "tally")}>An existing client and a lead</Link>
        <Link href="/clients/duplicates?only=strong" className={pill(only === "strong")}>Very likely the same · {groups.filter((g) => g.strength === "strong").length}</Link>
        <Link href="/clients/duplicates?only=possible" className={pill(only === "possible")}>Possibly the same · {groups.filter((g) => g.strength === "possible").length}</Link>
        <span className="text-stone-600">Nothing is merged here. Open a company, then use “Same company listed twice? Type the other one” to merge.</span>
      </div>
      <div className="space-y-2">
        {shown.map((g, n) => (
          <div key={g.companies.map((c) => c.id).join("-")} className="rounded-xl border border-stone-300 bg-white p-2.5 text-[13px] text-black shadow-sm">
            <div className="mb-1 flex flex-wrap items-center gap-2"><b className="text-stone-600">{n + 1}</b><span className={`rounded-full px-2 py-0.5 text-[11px] font-bold ${g.strength === "strong" ? "bg-red-600 text-white" : "bg-stone-200 text-stone-900"}`}>{g.strength === "strong" ? "Very likely the same" : "Possibly the same"}</span>{g.reasons.slice(0, 4).map((r) => <span key={r} className="rounded-full bg-amber-100 px-2 py-0.5 text-[11px] font-semibold text-amber-950">{r}</span>)}</div>
            <table className="w-full text-left"><thead><tr className="text-[10.5px] uppercase tracking-wide text-stone-600"><th className="px-2 py-0.5">Company</th><th className="px-2 py-0.5">Type</th><th className="px-2 py-0.5 text-right">Enquiries</th><th className="px-2 py-0.5 text-right">Invoices</th><th className="px-2 py-0.5">Last enquiry</th><th className="px-2 py-0.5">E-mail domain · other names</th></tr></thead><tbody>
              {g.companies.map((c) => (
                <tr key={c.id} className="border-t border-stone-200">
                  <td className="px-2 py-1 font-semibold"><Link href={`/clients/${c.id}`} className="text-red-700 hover:underline">{c.name}</Link></td>
                  <td className="px-2 py-1">{c.in_tally ? "Existing client" : "Lead"} · {c.active ? "Active" : "Dormant"}</td>
                  <td className="px-2 py-1 text-right tabular-nums">{c.enq}</td><td className="px-2 py-1 text-right tabular-nums">{c.inv}</td>
                  <td className="px-2 py-1">{c.last ?? "NA"}</td>
                  <td className="px-2 py-1 text-stone-700">{[...c.domains, ...c.aliases].join(", ") || "NA"}</td>
                </tr>
              ))}
            </tbody></table>
          </div>
        ))}
        {!shown.length && <div className="rounded-xl border border-stone-300 bg-white p-4 text-sm text-stone-700">No groups in this view.</div>}
      </div>
    </>
  );
}
