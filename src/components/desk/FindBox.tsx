"use client";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { SuggestPanel, useDeskSuggest } from "./SuggestPanel";

/**
 * "Find anything": as soon as you type, matching companies, quotations, enquiries, PIs, POs and tax invoices appear under the box (company name even with a typo,
 * quotation number like M086, roller, size, coating, contact person). Arrow keys and Enter pick one; press Find to see everything.
 */
export default function FindBox({ defaultValue = "", placeholder, autoFocus }: { defaultValue?: string; placeholder: string; autoFocus?: boolean }) {
  const router = useRouter();
  const [q, setQ] = useState(defaultValue);
  const [open, setOpen] = useState(false);
  const [sel, setSel] = useState(-1);
  const { groups, busy, flat } = useDeskSuggest(q);
  useEffect(() => setSel(-1), [groups]);

  return (
    <form action="/desk/find" className="mb-6 flex gap-2" onSubmit={(e) => { if (sel >= 0 && flat[sel]) { e.preventDefault(); setOpen(false); router.push(flat[sel].href); } }}>
      <div className="relative min-w-0 flex-1">
        <input name="q" value={q} autoComplete="off" autoFocus={autoFocus} placeholder={placeholder}
          onChange={(e) => { setQ(e.target.value); setOpen(true); setSel(-1); }} onFocus={() => setOpen(true)} onBlur={() => setTimeout(() => setOpen(false), 150)}
          onKeyDown={(e) => {
            if (e.key === "ArrowDown") { e.preventDefault(); setSel(Math.min(flat.length - 1, sel + 1)); }
            if (e.key === "ArrowUp") { e.preventDefault(); setSel(Math.max(-1, sel - 1)); }
            if (e.key === "Escape") setOpen(false);
          }}
          className="w-full rounded-xl border border-stone-300 bg-white px-4 py-3 text-[16px] focus:border-red-500 focus:outline-none focus:ring-1 focus:ring-red-300" />
        {open ? <SuggestPanel groups={groups} busy={busy} q={q} sel={sel} setSel={setSel} onPick={(it) => { setOpen(false); router.push(it.href); }}
          footer={<button type="submit" className="mt-1 block w-full border-t border-stone-200 px-3 py-2 text-left text-[13px] font-semibold text-red-700 hover:bg-stone-50">See everything for &ldquo;{q.trim()}&rdquo; →</button>} /> : null}
      </div>
      <button className="rounded-xl bg-red-600 px-5 py-3 text-[15px] font-semibold text-white hover:bg-red-700">Find</button>
    </form>
  );
}
