import Link from "@/components/NoPrefetchLink";
import { query } from "@/lib/db";
import { restoreEnquiry } from "@/lib/binActions";
import { Card, PageHead, fmtDate } from "@/components/ui";

export const dynamic = "force-dynamic";

/** Enquiries that were moved to the bin. Restore puts one back exactly as it was. */
export default async function Bin() {
  const rows = await query<{ id: number; enquiry_no: string; company: string; d: string | null; subject: string | null; binned: string }>(
    `SELECT e.id, e.enquiry_no, c.name AS company, e.enquiry_date::text AS d, e.subject, e.binned_at::text AS binned
     FROM enquiries e JOIN clients c ON c.id=e.client_id WHERE e.binned_at IS NOT NULL ORDER BY e.binned_at DESC LIMIT 300`);
  return (
    <>
      <PageHead title="Bin" sub="Enquiries you moved to the bin. They are hidden from every list and total, and nothing is erased." />
      <Card title={`${rows.length} in the bin`}>
        {rows.length === 0 ? <p className="text-sm text-stone-600">The bin is empty. Use the bin icon on a tracker row to put an enquiry here. <Link href="/" className="underline">Back to the tracker</Link></p> : (
          <ul className="divide-y divide-stone-100 text-[13px]">
            {rows.map((r) => (
              <li key={r.id} className="flex flex-wrap items-center gap-2 py-2">
                <span className="font-semibold">{r.company}</span>
                <span className="text-stone-600">{r.d ? fmtDate(r.d) : ""} · {r.subject ?? ""}</span>
                <span className="text-[11px] text-stone-500">binned {fmtDate(r.binned.slice(0, 10))}</span>
                <form action={async () => { "use server"; await restoreEnquiry(r.id); }} className="ml-auto">
                  <button className="rounded-md border border-stone-300 px-2.5 py-1 text-[12px] font-semibold hover:bg-stone-50">Restore</button>
                </form>
              </li>
            ))}
          </ul>
        )}
      </Card>
    </>
  );
}
