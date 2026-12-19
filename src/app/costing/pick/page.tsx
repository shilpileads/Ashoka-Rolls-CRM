import Link from "next/link";
import { redirect } from "next/navigation";
import { pickRows } from "@/lib/costDash/pickRows";
import { PageHead } from "@/components/ui";
import LiveSearch from "@/components/LiveSearch";
import { fmt } from "@/lib/costDash/format";

export const dynamic = "force-dynamic";
type SP = Promise<Record<string, string | undefined>>;

/** Create menu: Generate costing, New roller or Job work. Pick the enquiry (its roller line) and the matching dashboard opens. */
export default async function PickCosting({ searchParams }: { searchParams: SP }) {
  const sp = await searchParams;
  const type = sp.type === "job_work" ? "job_work" : "new_roll";
  const q = (sp.q ?? "").trim();
  const label = type === "new_roll" ? "New roller" : "Job work";
  const rows = await pickRows(type, q);
  // the menu opens the costing dashboard itself (the newest enquiry that still needs a costing); the list is one click away
  if (!sp.list && !q) {
    const go = rows.find((r) => !r.cstatus) ?? rows[0];
    if (go) redirect(`/enquiries/${go.id}/costing${go.rid ? `?roll=${go.rid}` : ""}`);
  }
  const pill = (on: boolean) => `rounded-md border px-3 py-1 text-[12.5px] font-semibold ${on ? "border-red-600 bg-red-600 text-white" : "border-stone-300 bg-white text-stone-800 hover:bg-stone-50"}`;
  return (
    <>
      <PageHead title={`Generate costing: ${label}`} sub="Pick the enquiry. The costing dashboard opens with the enquiry's details already in it." />
      <div className="mb-3 flex flex-wrap items-center gap-2 text-[13px] text-black">
        <Link href="/costing/pick?type=new_roll&list=1" className={pill(type === "new_roll")}>New roller</Link>
        <Link href="/costing/pick?type=job_work&list=1" className={pill(type === "job_work")}>Job work</Link>
        <form className="ml-2 flex items-center gap-2"><input type="hidden" name="type" value={type} /><input type="hidden" name="list" value="1" /><LiveSearch name="q" defaultValue={q} placeholder="Search by company, enquiry no. or subject" className="w-72 rounded-lg border border-stone-300 px-2.5 py-1.5" /></form>
        <Link href="/quotedesk" className="ml-auto font-semibold text-red-700 underline">Create a new enquiry first</Link>
      </div>
      <div className="overflow-hidden rounded-xl border border-stone-300 bg-white text-[13px] text-black shadow-sm">
        <table className="w-full text-left"><thead className="bg-stone-50 text-[10.5px] uppercase tracking-wide text-stone-600"><tr><th className="px-3 py-2">Enquiry</th><th className="px-3 py-2">Company</th><th className="px-3 py-2">Roller</th><th className="px-3 py-2">Costing</th></tr></thead><tbody>
          {rows.map((r, k) => (
            <tr key={`${r.id}-${r.rid ?? k}`} className="border-t border-stone-200">
              <td className="px-3 py-1.5"><Link href={`/enquiries/${r.id}`} className="font-semibold text-red-700 hover:underline">{r.enquiry_no}</Link><div className="text-[11.5px] text-stone-600">{r.d ?? ""}</div></td>
              <td className="px-3 py-1.5"><div className="font-semibold">{r.client}</div><div className="max-w-[340px] truncate text-[11.5px] text-stone-600">{r.subject}</div></td>
              <td className="px-3 py-1.5">{r.rid ? `Line ${r.line_no}: ${[r.roll_type, r.dia && r.fl ? `${r.dia} x ${r.fl}` : ""].filter(Boolean).join(", ") || "no details"}` : <span className="text-stone-500">No roller line recorded</span>}</td>
              <td className="px-3 py-1.5">
                <Link href={`/enquiries/${r.id}/costing${r.rid ? `?roll=${r.rid}` : ""}`} className={`rounded-md border px-3 py-1 text-[12.5px] font-semibold ${r.cstatus ? "border-emerald-700 bg-emerald-100 text-emerald-900" : "border-black bg-black text-white"}`}>
                  {r.cstatus ? `See costing${r.total != null ? ` · Rs ${fmt(Math.round(r.total))}` : ""}` : "Generate costing"}
                </Link>
              </td>
            </tr>
          ))}
          {!rows.length && <tr><td colSpan={4} className="px-3 py-4 text-stone-600">No open {label.toLowerCase()} enquiries{q ? " match that search" : ""}. Use “Create a new enquiry first”.</td></tr>}
        </tbody></table>
      </div>
    </>
  );
}
