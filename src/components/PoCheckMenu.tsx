import Link from "@/components/NoPrefetchLink";

export type PoCand = { key: string; label: string; suggested?: boolean };

/** "Check PO ▾": pick what to check the client's PO against; the page then opens both documents side by side with what differs. */
export function PoCheckMenu({ poId, options, siblings = [] }: { poId: number; options: PoCand[]; siblings?: number[] }) {
  if (!options.length) return null;
  return (
    <details className="relative inline-block">
      <summary className="inline-flex cursor-pointer list-none items-center gap-0.5 rounded-full border border-red-300 bg-red-50 px-2 py-0.5 text-[10px] font-semibold text-red-700 hover:border-red-500 hover:bg-red-100 [&::-webkit-details-marker]:hidden" title="Check this PO against our PI or quotation">Check PO ▾</summary>
      <div className="absolute left-0 top-6 z-40 w-60 rounded-lg border border-stone-300 bg-white py-1 text-[11px] font-normal text-black shadow-xl">
        {siblings.length > 1 ? (
          <>
            <div className="px-2.5 pb-1 text-[10px] font-bold uppercase tracking-wide text-stone-600">All {siblings.length} POs together, against</div>
            {options.map((o) => <Link key={"all" + o.key} href={`/po-check?po=${siblings.join(",")}&against=${o.key}`} className="block px-2.5 py-1 hover:bg-stone-100">{o.label}{o.suggested ? <span className="ml-1 rounded bg-emerald-100 px-1 text-[10px] font-semibold text-emerald-900">suggested</span> : null}</Link>)}
            <div className="mt-1 border-t border-stone-200 px-2.5 pb-1 pt-1.5 text-[10px] font-bold uppercase tracking-wide text-stone-600">This PO alone, against</div>
          </>
        ) : <div className="px-2.5 pb-1 text-[10px] font-bold uppercase tracking-wide text-stone-600">Check against</div>}
        {options.map((o) => <Link key={o.key} href={`/po-check?po=${poId}&against=${o.key}`} className="block px-2.5 py-1 hover:bg-stone-100">{o.label}{o.suggested ? <span className="ml-1 rounded bg-emerald-100 px-1 text-[10px] font-semibold text-emerald-900">suggested</span> : null}</Link>)}
      </div>
    </details>
  );
}
