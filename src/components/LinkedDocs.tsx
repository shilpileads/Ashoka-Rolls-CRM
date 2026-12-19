import Link from "next/link";
import type { Linked } from "@/lib/linkedTypes";

const chip = "inline-flex items-center gap-1.5 rounded-md border border-stone-300 bg-white px-2.5 py-1 text-[12.5px] text-stone-800";
const a = "font-semibold text-red-700 underline-offset-2 hover:underline";
const none = "text-stone-400";

/** One row on any screen: the enquiry and its quotation, PI, PO (job order) and challan, each a link. */
export default function LinkedDocs({ l, className = "" }: { l: Linked | null | undefined; className?: string }) {
  if (!l) return null;
  return (
    <div className={`flex flex-wrap items-center gap-2 ${className}`}>
      <span className={chip}><Link href={`/enquiries/${l.enquiryId}`} className={a} prefetch={false}>Enquiry</Link></span>
      <span className={chip}>Quotation {l.quote ? <Link href={`/quotes/${l.quote.id}`} className={a} prefetch={false}>{l.quote.no}</Link> : <span className={none}>none</span>}</span>
      <span className={chip}>PI {l.pi ? <Link href={`/pi/${l.pi.id}`} className={a} prefetch={false}>{l.pi.no}</Link> : <span className={none}>none</span>}</span>
      <span className={chip}>PO / job order {l.pos.length ? l.pos.slice(0, 3).map((p) => <span key={p.id} className="inline-flex items-center gap-1"><Link href={`/po/${p.id}`} className={a} prefetch={false}>{p.no}</Link>{p.file ? <a href={p.file} target="_blank" className="text-stone-600 underline">file</a> : null}</span>) : <span className={none}>none</span>}</span>
      <span className={chip}>Challan {l.challans.length ? l.challans.slice(0, 4).map((c) => <span key={c.id} className="inline-flex items-center gap-1"><Link href={`/jobwork/${c.clientId}?show=all&open=${c.id}`} className={a} prefetch={false}>{c.no}</Link>{c.file ? <a href={`${c.file}&dl=1`} className="text-stone-600 underline">download</a> : <Link href={`/desk/challan/new?jobcard=${c.id}`} className="text-stone-600 underline" prefetch={false}>add copy</Link>}</span>) : <Link href={`/desk/challan/new?enquiry=${l.enquiryId}`} className={a} prefetch={false}>upload</Link>}</span>
    </div>
  );
}
