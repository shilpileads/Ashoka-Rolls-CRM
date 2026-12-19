import Link from "@/components/NoPrefetchLink";
import AddFilesBox from "@/components/AddFilesBox";

const BTN = "whitespace-nowrap rounded-md border border-stone-300 bg-white px-3 py-1.5 text-[13px] font-semibold text-stone-800 hover:border-red-400 hover:text-red-700";

/** Where each paper of an order is added, already tied to this enquiry: the drawings here, the others on the page that reads the paper and fills in its details. */
export default function AddToOrder({ enquiryId }: { enquiryId: number }) {
  const rows: { name: string; hint: string; actions: React.ReactNode }[] = [
    { name: "Drawing(s)", hint: "Kept with the enquiry. Pick one or many files (PDF, image, DWG).", actions: <AddFilesBox enquiryId={enquiryId} fixedKind="drawing" label="Upload drawing(s)" /> },
    { name: "Quotation", hint: "A quotation you made outside the app is read and filled in.", actions: <><Link href={`/quotes/upload?enquiry=${enquiryId}`} className={BTN}>Upload a quotation</Link><Link href={`/enquiries/${enquiryId}/quote`} className={BTN}>Make one here</Link></> },
    { name: "PO", hint: "The client's purchase order.", actions: <Link href={`/po/new?enquiry=${enquiryId}`} className={BTN}>Upload a PO</Link> },
    { name: "PI", hint: "A PI made outside is read and kept as it is.", actions: <><Link href={`/desk/pi/new?mode=upload&enquiry=${enquiryId}`} className={BTN}>Upload a PI made outside</Link><Link href={`/pi/new?enquiry=${enquiryId}`} className={BTN}>Make one here</Link></> },
    { name: "Challan", hint: "The challan the rollers came in on.", actions: <Link href={`/desk/challan/new?enquiry=${enquiryId}`} className={BTN}>Upload a challan</Link> },
    { name: "Tax invoice", hint: "The invoice made in Tally or elsewhere.", actions: <Link href={`/invoices/new?enquiry=${enquiryId}`} className={BTN}>Upload a tax invoice</Link> },
  ];
  return (
    <div className="divide-y divide-stone-200 text-[13.5px] text-stone-900">
      {rows.map((r) => (
        <div key={r.name} className="flex flex-wrap items-center gap-x-4 gap-y-1.5 py-2 first:pt-0 last:pb-0">
          <div className="w-28 shrink-0 font-semibold">{r.name}</div>
          <div className="flex flex-wrap items-center gap-1.5">{r.actions}</div>
          <div className="text-[12.5px] text-stone-600">{r.hint}</div>
        </div>
      ))}
    </div>
  );
}
