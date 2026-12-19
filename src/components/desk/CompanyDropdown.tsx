"use client";
import { useEffect, useState } from "react";

export interface Sug { id: number; name: string; in_tally: boolean; city: string | null; state: string | null; via?: string }

/** Companies whose name matches what is being typed (the same matching the rest of the app uses: any words, or the letters run together). */
export function useCompanySuggest(q: string): Sug[] {
  const [items, setItems] = useState<Sug[]>([]);
  useEffect(() => {
    const v = q.trim();
    if (v.length < 2) { setItems([]); return; }
    let alive = true;
    const t = setTimeout(async () => {
      try { const j = (await (await fetch(`/api/company-suggest?q=${encodeURIComponent(v)}`)).json()) as { items?: Sug[] }; if (alive) setItems(j.items ?? []); } catch { /* no suggestions */ }
    }, 180);
    return () => { alive = false; clearTimeout(t); };
  }, [q]);
  return items;
}

/** The list that drops under a search box: company names, each with Client / Lead and where it is. Picking one goes to that company. */
export function SuggestList({ items, onPick, sel }: { items: Sug[]; onPick: (c: Sug) => void; sel?: number }) {
  if (!items.length) return null;
  return (
    <div className="absolute left-0 right-0 top-full z-30 mt-1 max-h-80 overflow-y-auto rounded-xl border border-stone-300 bg-white py-1 shadow-lg">
      <div className="px-3 pb-1 pt-1.5 text-[10.5px] font-bold uppercase tracking-wide text-stone-500">Companies</div>
      {items.map((c, k) => (
        <button key={c.id} type="button" onMouseDown={(e) => { e.preventDefault(); onPick(c); }}
          className={`flex w-full items-center justify-between gap-3 px-3 py-2 text-left text-[14px] hover:bg-stone-100 ${sel === k ? "bg-stone-100" : ""}`}>
          <span className="truncate font-medium text-stone-900">{c.name}{c.via ? <span className="ml-1.5 text-[12px] font-normal text-stone-600">({c.via})</span> : null}</span>
          <span className="flex shrink-0 items-center gap-2 text-[12px] text-stone-600">
            {[c.city, c.state].filter(Boolean).join(", ")}
            <span className={`rounded-full px-2 py-0.5 font-semibold ${c.in_tally ? "bg-emerald-100 text-emerald-900" : "bg-sky-100 text-sky-900"}`}>{c.in_tally ? "Client" : "Lead"}</span>
          </span>
        </button>
      ))}
    </div>
  );
}
