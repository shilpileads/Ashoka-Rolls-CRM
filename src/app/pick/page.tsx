import Link from "@/components/NoPrefetchLink";
import LiveSearch from "@/components/LiveSearch";
import { query } from "@/lib/db";
import { PageHead, fmtDate } from "@/components/ui";

export const dynamic = "force-dynamic";
const TARGET: Record<string, { title: string; href: (id: number) => string }> = {
  quote: { title: "New quotation", href: (id) => `/enquiries/${id}/quote` },
  pi: { title: "New proforma invoice", href: (id) => `/pi/new?enquiry=${id}` },
  invoice: { title: "New tax invoice", href: (id) => `/invoices/new?enquiry=${id}` },
  revise: { title: "Revise a quotation", href: (id) => `/enquiries/${id}/revise` },
  challan: { title: "Record a challan (upload its copy)", href: (id) => `/enquiries/${id}/challan` },
  po: { title: "Upload a PO", href: (id) => `/po/new?enquiry=${id}` },
};

/** Quotations, PIs and tax invoices belong to an enquiry. This finds it by company in two clicks. */
export default async function Pick({ searchParams }: { searchParams: Promise<{ for?: string; q?: string }> }) {
  const sp = await searchParams; const t = TARGET[sp.for ?? ""] ?? TARGET.quote; const q = (sp.q ?? "").trim();
  const rows = q.length >= 2 ? await query<{ id: number; company: string; d: string | null; stage: string; subject: string | null; typ: string }>(
    `SELECT e.id, c.name AS company, e.enquiry_date::text AS d, e.stage, e.subject, e.enquiry_type AS typ FROM enquiries e JOIN clients c ON c.id=e.client_id
     WHERE e.duplicate_of IS NULL AND NOT c.hidden AND name_match(c.name, '%'||$1||'%') ORDER BY e.enquiry_date DESC NULLS LAST LIMIT 40`, [q]) : [];
  return (
    <>
      <PageHead title={t.title} sub="Which company is it for? Type a name, then pick the enquiry." />
      <form method="get" action="/pick" className="mb-4 flex gap-2">
        <input type="hidden" name="for" value={sp.for ?? "quote"} />
        <LiveSearch name="q" defaultValue={q} autoFocus placeholder="Company name…" className="w-80 rounded-md border border-stone-300 bg-white px-3 py-2 text-sm" />
        <button className="rounded-md bg-stone-900 px-4 py-2 text-sm font-semibold text-white">Find</button>
      </form>
      <div className="space-y-1.5">
        {rows.map((r) => (
          <Link key={r.id} href={t.href(r.id)} className="flex items-center gap-4 rounded-lg border border-stone-200 bg-white px-3 py-2 text-[13px] hover:border-red-400">
            <b className="text-stone-950">{r.company}</b><span className="text-stone-600">{fmtDate(r.d)}</span><span className="text-stone-600">{r.typ === "new_roll" ? "New roll" : "Jobwork"}</span><span className="truncate text-stone-500">{r.subject}</span><span className="ml-auto rounded bg-stone-100 px-1.5 py-0.5 text-[11px] font-semibold capitalize text-stone-700">{r.stage}</span>
          </Link>
        ))}
        {q.length >= 2 && rows.length === 0 && <div className="rounded-lg border border-dashed border-stone-300 p-6 text-center text-[13px] text-stone-600">No enquiry for that company. <Link href="/newroll" className="text-red-700 underline">Create one first</Link>.</div>}
      </div>
    </>
  );
}
