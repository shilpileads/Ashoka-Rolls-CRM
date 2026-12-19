import Link from "@/components/NoPrefetchLink";
import FindBox from "@/components/desk/FindBox";

export const dynamic = "force-dynamic";

interface Act { label: string; href: string }
const FOLDERS: { href: string; title: string; acts: Act[] }[] = [
  { href: "/desk/companies", title: "Companies", acts: [] },
  { href: "/desk/enquiries", title: "Enquiries", acts: [{ label: "Make", href: "/quotedesk" }, { label: "From a PI", href: "/desk/pi/new?mode=upload" }, { label: "From a quotation", href: "/quotes/upload" }, { label: "Edit", href: "/desk/enquiries" }] },
  { href: "/desk/costing", title: "Costing sheets", acts: [{ label: "Make new roller", href: "/costing/pick?type=new_roll" }, { label: "Make job work", href: "/costing/pick?type=job_work" }, { label: "Edit", href: "/desk/costing" }] },
  { href: "/desk/quotations", title: "Quotations", acts: [{ label: "Make", href: "/pick?for=quote" }, { label: "Upload", href: "/quotes/upload" }, { label: "Edit", href: "/desk/quotations?status=draft" }, { label: "Revise", href: "/pick?for=revise" }] },
  { href: "/desk/po", title: "PO", acts: [{ label: "Upload", href: "/po/new" }, { label: "Edit", href: "/desk/po" }] },
  { href: "/desk/pi", title: "PI", acts: [{ label: "Make", href: "/desk/pi/new?mode=make" }, { label: "Upload", href: "/desk/pi/new?mode=upload" }, { label: "Edit", href: "/desk/pi" }] },
  { href: "/desk/invoices", title: "Tax invoices", acts: [{ label: "Make", href: "/pick?for=invoice" }, { label: "Edit", href: "/desk/invoices" }] },
  { href: "/desk/challan", title: "Challans", acts: [{ label: "Upload", href: "/desk/challan/new" }] },
  { href: "/desk/payments", title: "Payments", acts: [] },
  { href: "/desk/balance", title: "Balance and reminders", acts: [] },
  { href: "/desk/dispatch", title: "Dispatch", acts: [{ label: "Make", href: "/jobwork/dispatch" }] },
];

/** The front door: one search box and the folders, drawn as real folders (a tab on top), small enough to see all of them at once. Each folder carries only the buttons that apply to it. */
export default function DeskHome() {
  return (
    <>
      <div className="mb-3">
        <h1 className="text-2xl font-semibold tracking-tight text-stone-900">Home</h1>
      </div>
      <FindBox placeholder="Find anything: a company, a quotation number like M086, a roller, a size..." />
      {/* every folder the same size; the buttons start at the same height and sit one below the other, all the same width */}
      <div className="grid auto-rows-fr grid-cols-2 gap-x-4 gap-y-6 pt-4 md:grid-cols-3 xl:grid-cols-6">
        {FOLDERS.map((f) => (
          <div key={f.href} className="group/f relative">
            {/* the tab */}
            <div className="absolute -top-3 left-0 h-4 w-[44%] rounded-t-xl border border-b-0 border-amber-300 bg-amber-100 transition group-hover/f:border-red-400 group-hover/f:bg-red-100" />
            <div className="relative flex h-full flex-col rounded-b-xl rounded-tr-xl border border-amber-300 bg-gradient-to-b from-amber-50 to-amber-100/70 p-3 shadow-[0_1px_2px_rgba(120,80,0,0.12)] transition group-hover/f:border-red-400 group-hover/f:shadow-md">
              <Link href={f.href} className="block after:absolute after:inset-0 after:rounded-b-xl after:rounded-tr-xl after:content-['']">
                <div className="h-11 text-[17px] font-semibold leading-tight tracking-tight text-stone-900 group-hover/f:text-red-700">{f.title}</div>
              </Link>
              <div className="mt-2 flex flex-col gap-1">
                {[{ label: "See all", href: f.href } as Act, ...f.acts].map((a) => (
                  <Link key={a.label} href={a.href} className="relative z-10 block truncate rounded-md border border-amber-300 bg-white/80 px-2 py-1.5 text-center text-[12px] font-semibold leading-none text-stone-800 hover:border-red-400 hover:bg-white hover:text-red-700">{a.label}</Link>
                ))}
              </div>
            </div>
          </div>
        ))}
      </div>
    </>
  );
}
