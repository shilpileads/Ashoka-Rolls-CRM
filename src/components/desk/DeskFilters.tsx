"use client";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { SuggestPanel, useDeskSuggest } from "./SuggestPanel";
import { parseDateWords } from "@/lib/dateWords";

const box = "rounded-lg border border-stone-300 bg-white px-3 py-2 text-[14px] focus:border-red-500 focus:outline-none focus:ring-1 focus:ring-red-300";

/**
 * The one search row every folder has: a box that searches while you type (company names drop down under it), plus Work type and Date.
 * `companyMode`: in the Companies folder a picked company opens its folder; in every other folder it narrows that folder to the company.
 */
export default function DeskFilters({ placeholder, statusOpts, noWork, noDate, companyMode = "filter" }: { placeholder: string; statusOpts?: [string, string][]; noWork?: boolean; noDate?: boolean; companyMode?: "open" | "filter" }) {
  const router = useRouter(), path = usePathname(), sp = useSearchParams();
  const [q, setQ] = useState(sp.get("q") ?? "");
  const [open, setOpen] = useState(false);
  const [sel, setSel] = useState(-1);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const { groups, busy, flat } = useDeskSuggest(q);
  useEffect(() => setSel(-1), [groups]);
  useEffect(() => () => clearTimeout(timer.current), []);
  const go = (patch: Record<string, string>) => {
    const p = new URLSearchParams(sp.toString());
    for (const [k, v] of Object.entries(patch)) { if (v) p.set(k, v); else p.delete(k); }
    p.delete("n");
    const s = p.toString();
    router.replace(s ? `${path}?${s}` : path, { scroll: false });
  };
  // a company narrows this folder to it (or opens it, in the Companies folder); anything else (a quotation, a PI, an enquiry...) opens itself
  const pick = (it: { href: string }) => {
    setOpen(false); setSel(-1);
    const m = /^\/desk\/companies\/(\d+)$/.exec(it.href);
    if (!m || companyMode === "open") { router.push(it.href); return; }
    clearTimeout(timer.current); setQ("");
    go({ company: m[1], q: "" });
  };
  // a date typed in the box ("7 dec", "last week") is understood by the list; say what it was understood as
  const dw = sp.get("from") || sp.get("to") ? null : parseDateWords(sp.get("q") ?? "");
  const active = ["q", "work", "from", "to", "status", "kind", "mgr", "industry", "state", "market", "served"].some((k) => sp.get(k));
  return (
    <div className="mb-4 flex flex-wrap items-center gap-2">
      <div className="relative min-w-[16rem] flex-1">
        <input value={q} placeholder={placeholder} autoComplete="off" className={`${box} w-full`}
          onChange={(e) => { setQ(e.target.value); setOpen(true); setSel(-1); clearTimeout(timer.current); const v = e.target.value; timer.current = setTimeout(() => go({ q: v.trim() }), 300); }}
          onFocus={() => setOpen(true)} onBlur={() => setTimeout(() => setOpen(false), 120)}
          onKeyDown={(e) => {
            if (e.key === "ArrowDown") { e.preventDefault(); setSel(Math.min(flat.length - 1, sel + 1)); }
            if (e.key === "ArrowUp") { e.preventDefault(); setSel(Math.max(-1, sel - 1)); }
            if (e.key === "Enter" && sel >= 0 && flat[sel]) { e.preventDefault(); pick(flat[sel]); }
            if (e.key === "Escape") setOpen(false);
          }} />
        {open ? <SuggestPanel groups={groups} busy={busy} q={q} sel={sel} setSel={setSel} onPick={pick} /> : null}
        {dw ? <div className="mt-1 text-[12.5px] font-semibold text-stone-700">📅 Showing {dw.label}{dw.rest ? <span className="font-normal"> · matching “{dw.rest}”</span> : null}</div> : null}
      </div>
      {noWork ? null : (
        <select value={sp.get("work") ?? ""} onChange={(e) => go({ work: e.target.value })} className={box} aria-label="Type of work">
          <option value="">All work</option><option value="new">New roll</option><option value="job">Job work</option>
        </select>
      )}
      {statusOpts ? (
        <select value={sp.get("status") ?? ""} onChange={(e) => go({ status: e.target.value })} className={box} aria-label="Status">
          <option value="">Any status</option>{statusOpts.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
        </select>
      ) : null}
      {noDate ? null : <label className="flex items-center gap-1 text-[12px] text-stone-600">From <input type="date" defaultValue={sp.get("from") ?? ""} onChange={(e) => go({ from: e.target.value })} className={box} /></label>}
      {noDate ? null : <label className="flex items-center gap-1 text-[12px] text-stone-600">To <input type="date" defaultValue={sp.get("to") ?? ""} onChange={(e) => go({ to: e.target.value })} className={box} /></label>}
      {active ? <button type="button" className="text-[13px] font-semibold text-stone-600 underline hover:text-red-700" onClick={() => { setQ(""); const p = new URLSearchParams(); const c = sp.get("company"); if (c) p.set("company", c); const s = p.toString(); router.replace(s ? `${path}?${s}` : path, { scroll: false }); }}>Clear</button> : null}
    </div>
  );
}
