import Link from "@/components/NoPrefetchLink";

interface Counts { ne: number; nc: number; nq: number; nrev: number; npi: number; npo: number; nadv: number; nti: number; nbal: number; ndisp: number; nch: number }

/** The company's folders in three columns, in the order the work goes (enquiry to dispatch): each opens that folder, already narrowed to this company, with its own Make / Upload / Edit / Revise at the top. */
export default function FolderStrip({ id, c }: { id: number; c: Counts }) {
  const q = `?company=${id}`;
  const items: [string, string, number][] = [
    ["Enquiries", `/desk/enquiries${q}`, c.ne],
    ["Costing sheets", `/desk/costing${q}`, c.nc],
    ["Quotations", `/desk/quotations${q}`, c.nq],
    ["Revisions", `/desk/quotations${q}&status=revised`, c.nrev],
    ["PI", `/desk/pi${q}`, c.npi],
    ["PO", `/desk/po${q}`, c.npo],
    ["Challans received", `/desk/challan${q}`, c.nch],
    ["Advance payments", `/desk/payments${q}&status=advance`, c.nadv],
    ["Tax invoices", `/desk/invoices${q}`, c.nti],
    ["Balance to collect", `/desk/balance${q}`, c.nbal],
    ["Dispatch", `/desk/dispatch${q}`, c.ndisp],
  ];
  return (
    <div className="grid grid-cols-2 gap-2.5 md:grid-cols-3">
      {items.map(([label, href, n]) => (
        <Link key={label} href={href} className="flex items-center justify-between gap-2.5 rounded-xl border border-stone-300 bg-white px-4 py-2.5 text-[14px] font-semibold text-stone-900 hover:border-red-400 hover:text-red-700">
          {label}
          <span className={`rounded-full px-2 py-0.5 text-[12px] font-bold tabular-nums ${n ? "bg-stone-100 text-stone-800" : "bg-stone-50 text-stone-400"}`}>{n}</span>
        </Link>
      ))}
    </div>
  );
}
