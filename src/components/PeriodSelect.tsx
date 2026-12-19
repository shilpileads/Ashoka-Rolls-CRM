"use client";
import { useRouter } from "next/navigation";
import { useState } from "react";

/** The period picker: quick choices, any number of months ticked together, or a from–to range. */
export default function PeriodSelect({ label, presets, hrefs, hidden, months, monthList, pf, pt, path = "/" }: {
  path?: string; label: string; presets: [string, string][]; hrefs: Record<string, string>; hidden: [string, string][];
  months: string[]; monthList: { v: string; l: string }[]; pf: string; pt: string;
}) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [sel, setSel] = useState<string[]>(months);
  const [from, setFrom] = useState(pf), [to, setTo] = useState(pt);
  const go = (extra: Record<string, string>) => {
    const q = new URLSearchParams();
    for (const [k, v] of hidden) q.append(k, v);
    for (const [k, v] of Object.entries(extra)) q.set(k, v);
    setOpen(false);
    router.push(`${path}?${q.toString()}`);
  };
  const toggle = (v: string) => setSel((p) => (p.includes(v) ? p.filter((x) => x !== v) : [...p, v]));
  const chip = "rounded-full border border-stone-300 bg-white px-2.5 py-0.5 text-[12px] font-medium text-stone-800 hover:border-stone-600";
  return (
    <div className="relative flex items-center gap-2 text-[12px]">
      <button type="button" onClick={() => setOpen((o) => !o)} className="flex items-center gap-2 rounded-md border border-stone-300 bg-white px-2.5 py-1 text-[13px] font-semibold text-stone-900 hover:border-stone-600">
        {label} <span className="text-stone-500">▾</span>
      </button>
      {open && <div className="fixed inset-0 z-20" onClick={() => setOpen(false)} />}
      {open && (
        <div className="absolute left-0 top-full z-30 mt-1 w-[340px] rounded-xl border border-stone-300 bg-white p-3 shadow-lg">
          <div className="mb-2 flex flex-wrap gap-1.5">
            {presets.map(([k, l]) => <button key={k} type="button" onClick={() => { setOpen(false); router.push(hrefs[k]); }} className={chip}>{l}</button>)}
          </div>
          <div className="mb-1 flex items-center justify-between">
            <span className="text-[11px] font-bold uppercase tracking-wide text-stone-500">Pick months (any number)</span>
            {sel.length > 0 && <button type="button" onClick={() => setSel([])} className="text-[11px] text-stone-500 underline">clear</button>}
          </div>
          <div className="grid max-h-48 grid-cols-3 gap-1 overflow-auto rounded-lg border border-stone-200 p-1.5">
            {monthList.map((m) => (
              <label key={m.v} className={`flex cursor-pointer items-center gap-1.5 rounded-md px-1.5 py-1 ${sel.includes(m.v) ? "bg-stone-900 text-white" : "hover:bg-stone-100"}`}>
                <input type="checkbox" checked={sel.includes(m.v)} onChange={() => toggle(m.v)} className="accent-red-600" />{m.l}
              </label>
            ))}
          </div>
          <button type="button" disabled={sel.length === 0} onClick={() => go({ period: "ms", months: [...sel].sort().join(",") })}
            className="mt-2 w-full rounded-md bg-stone-900 px-2 py-1.5 font-semibold text-white disabled:opacity-40">Show {sel.length || ""} month{sel.length === 1 ? "" : "s"}</button>
          <div className="mt-3 border-t border-stone-100 pt-2">
            <span className="text-[11px] font-bold uppercase tracking-wide text-stone-500">Or a date range</span>
            <div className="mt-1 flex items-center gap-1">
              <input type="date" value={from} onChange={(e) => setFrom(e.target.value)} className="rounded-md border border-stone-300 px-1.5 py-0.5" />
              <span className="text-stone-500">to</span>
              <input type="date" value={to} onChange={(e) => setTo(e.target.value)} className="rounded-md border border-stone-300 px-1.5 py-0.5" />
              <button type="button" disabled={!from && !to} onClick={() => go({ period: "custom", pf: from, pt: to })} className="rounded-md border border-stone-900 px-2 py-0.5 font-semibold disabled:opacity-40">Apply</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
