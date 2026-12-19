"use client";
// The company name box: companies already in the app show as you type (Up / Down and Enter to pick),
// and a name that looks like one of them asks "is it this one?" before it can become a second copy.
import { useEffect, useRef, useState } from "react";
import { useArrowPick } from "@/components/useArrowPick";

interface Item { id: number; name: string; in_tally?: boolean; city?: string | null; state?: string | null }

const GENERIC = new Set(["ms", "m", "the", "and", "co", "company", "ltd", "limited", "pvt", "private", "llp", "inc", "corporation", "india", "paper", "papers", "mill", "mills", "industries", "industry", "board", "boards"]);
/** The words that tell one company from another; "S. R." and "SR" are the same. */
function words(s: string): string[] {
  const t = s.toLowerCase().replace(/^\s*m\/s\.?/, " ").split(/[^a-z0-9]+/).filter(Boolean);
  const joined: string[] = [];
  t.forEach((w, i) => { if (w.length === 1 && i > 0 && t[i - 1].length === 1) joined[joined.length - 1] += w; else joined.push(w); });
  return joined;
}
const core = (s: string) => words(s).filter((w) => !GENERIC.has(w));
function looksLike(typed: string, known: string) {
  const a = core(typed), b = core(known);
  if (a.join("").length < 3 || !b.length) return false;
  return a.join("") === b.join("") || a.every((w) => words(known).some((x) => x.startsWith(w))) || b.every((x) => a.includes(x));
}
const same = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();

export default function CompanyBox({ value, onChange, onDone, className, name, placeholder, label, autoFocus }: {
  value: string; onChange: (v: string) => void; onDone?: () => void; className?: string; name?: string; placeholder?: string; label?: string; autoFocus?: boolean;
}) {
  const [items, setItems] = useState<Item[]>([]), [focus, setFocus] = useState(false), [shut, setShut] = useState(false), [isNew, setIsNew] = useState("");
  const ref = useRef<HTMLInputElement>(null);
  useEffect(() => {
    const q = value.trim();
    if (q.length < 2) { setItems([]); return; }
    const ac = new AbortController();
    const t = setTimeout(() => { void fetch(`/api/company-suggest?q=${encodeURIComponent(q.slice(0, 60))}`, { signal: ac.signal }).then((r) => r.json()).then((j) => setItems((j.items ?? []) as Item[])).catch(() => undefined); }, 200);
    return () => { clearTimeout(t); ac.abort(); };
  }, [value]);
  const exact = items.some((i) => same(i.name, value));
  const close = !exact && !same(isNew, value) ? items.filter((i) => looksLike(value, i.name)).slice(0, 3) : [];
  const open = focus && !shut && items.length > 0 && !(items.length === 1 && exact);
  const pick = (n: string) => { onChange(n); setShut(true); setTimeout(() => ref.current?.blur(), 0); };
  const nav = useArrowPick(open ? items.length : 0, (i) => pick(items[i].name), value);
  // a form cannot be saved while the question is unanswered
  useEffect(() => { ref.current?.setCustomValidity(close.length ? "This looks like a company already in the app. Pick it below, or press \"No, it is a new company\"." : ""); }, [close.length]);
  const where = (i: Item) => [i.city, i.state].filter(Boolean).join(", ");
  return (
    <div className="relative">
      <input ref={ref} name={name} value={value} autoFocus={autoFocus} aria-label={label} placeholder={placeholder ?? "Start typing the company name"} autoComplete="off" className={className}
        onChange={(e) => { setShut(false); onChange(e.target.value); }} onFocus={() => { setFocus(true); setShut(false); }} onBlur={() => { setFocus(false); onDone?.(); }}
        onKeyDown={(e) => { if (e.key === "Escape") setShut(true); else if (open) nav.onKeyDown(e); }} />
      {open ? (
        <div ref={nav.list} className="absolute left-0 right-0 z-40 mt-1 max-h-72 min-w-[18rem] overflow-auto rounded-lg border border-stone-300 bg-white py-1 text-left normal-case tracking-normal shadow-xl">
          {items.map((i, k) => (
            <button key={i.id} type="button" data-pick={k === nav.sel ? "on" : undefined} onMouseDown={(e) => e.preventDefault()} onClick={() => pick(i.name)}
              className={`block w-full px-3 py-1.5 text-left text-[13px] ${k === nav.sel ? "bg-sky-100" : "hover:bg-stone-100"}`}>
              <b className="text-stone-950">{i.name}</b>
              <span className="ml-1.5 text-[11.5px] font-normal text-stone-600">{[where(i), i.in_tally ? "client" : "lead"].filter(Boolean).join(" · ")}</span>
            </button>
          ))}
        </div>
      ) : null}
      {close.length && !open ? (
        <div className="mt-1 rounded-md border border-amber-300 bg-amber-50 px-2 py-1.5 text-left text-[12.5px] font-normal normal-case tracking-normal text-amber-950">
          <b>Is it one of these?</b>
          {close.map((i) => <button key={i.id} type="button" onClick={() => pick(i.name)} className="mt-1 block w-full rounded border border-amber-300 bg-white px-2 py-1 text-left font-semibold hover:border-stone-700">{i.name}{where(i) ? <span className="font-normal text-stone-600"> · {where(i)}</span> : null}</button>)}
          <button type="button" onClick={() => setIsNew(value)} className="mt-1 text-sky-800 underline">No, it is a new company</button>
        </div>
      ) : null}
    </div>
  );
}
