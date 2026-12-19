import Link from "@/components/NoPrefetchLink";

const btn = "rounded-md border border-stone-300 bg-white px-3 py-1 text-[12.5px] font-semibold text-stone-800 hover:border-red-400 hover:text-red-700";
const main = "rounded-md bg-red-600 px-3 py-1 text-[12.5px] font-semibold text-white hover:bg-red-700";

/** What a transaction has so far, one line per paper, and what can be added to it from here. "NA" means there is no such paper (yet). */
export default function NextSteps({ enquiryId, created, challan, quotation, pi, piId, po }: {
  enquiryId: number; created?: boolean; challan?: string | null; quotation?: string | null; pi?: string | null; piId?: number | null; po?: string | null;
}) {
  const E = enquiryId;
  const Line = ({ label, have, children }: { label: string; have?: string | null; children: React.ReactNode }) => (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 border-b border-stone-200 py-2 last:border-0">
      <span className="w-24 shrink-0 text-[13px] font-semibold text-stone-700">{label}</span>
      {have ? <span className="text-[14px] font-semibold text-emerald-800">✓ {have}</span> : <span className="text-[14px] text-stone-500">NA</span>}
      <span className="ml-auto flex flex-wrap gap-2">{children}</span>
    </div>
  );
  return (
    <div className="mt-4 rounded-xl border border-stone-300 bg-white px-4 py-2">
      <div className="py-1.5 text-[12px] font-bold uppercase tracking-wide text-stone-600">This transaction so far: add the rest of its papers here</div>
      <Line label="Enquiry" have={created ? "made from this paper" : "already in the app"}><Link href={`/enquiries/${E}`} className={btn}>Open</Link></Line>
      <Line label="Challan" have={challan || null}><Link href={`/desk/challan/new?enquiry=${E}`} className={challan ? btn : main}>{challan ? "Add another" : "Upload the challan"}</Link></Line>
      <Line label="Quotation" have={quotation}><Link href={`/quotes/upload?enquiry=${E}`} className={btn}>Upload</Link><Link href={`/enquiries/${E}/quote`} className={btn}>Make</Link></Line>
      <Line label="PI" have={pi}>
        {piId ? <><Link href={`/pi/${piId}`} className={btn}>Open</Link><Link href={`/pi/${piId}?draft=1#mail`} className={btn}>Draft mail</Link></> : <><Link href={`/pi/new?enquiry=${E}`} className={main}>Make the PI</Link><Link href={`/desk/pi/new?mode=upload&enquiry=${E}`} className={btn}>Upload</Link></>}
      </Line>
      <Line label="PO" have={po}><Link href={`/po/new?enquiry=${E}`} className={btn}>Upload</Link></Line>
      <Line label="Other files" have={null}><Link href={`/enquiries/${E}#docs`} className={btn}>Add a file</Link></Line>
    </div>
  );
}
