"use client";
import { useRouter } from "next/navigation";
import { useMemo, useRef, useState, useTransition } from "react";
import { quoteSets, rateText, type QuoteSet, type QuoteVersion } from "@/lib/quoteNumber";

type Hit = QuoteVersion;
let cache: Hit[] | null = null; // the list is fetched once per page visit

/** Type a quotation number (071, m071, M081): only that number is listed. Picking it opens the quotations page with the original and every revision, each with its download. */
export default function QuoteSearch({ big = false }: { big?: boolean }) {
  const router = useRouter();
  const [q, setQ] = useState("");
  const [all, setAll] = useState<Hit[] | null>(cache);
  const [open, setOpen] = useState(false);
  const [sel, setSel] = useState(0);
  const [opening, setOpening] = useState<string | null>(null);
  const [, start] = useTransition();
  const loading = useRef(false);

  const load = async () => {
    if (cache || loading.current) return;
    loading.current = true;
    try { cache = ((await (await fetch("/api/quote-suggest?all=1")).json()) as { items: Hit[] }).items ?? []; setAll(cache); } catch { /* try again on the next focus */ } finally { loading.current = false; }
  };
  const hits = useMemo(() => (all ? quoteSets(all, q, 10) : []), [q, all]);

  const pick = (h: QuoteSet) => {
    const to = `/desk/quotations?q=${encodeURIComponent(h.short)}&c=${h.client_id}`;
    setOpening(h.short); setOpen(false); setQ("");
    start(() => router.push(to));
    setTimeout(() => { if (window.location.pathname !== "/desk/quotations") window.location.assign(to); }, 2500); // if the soft jump did not happen, go there the plain way
  };
  const day = (d: string | null) => (!d ? "" : new Date(d + "T00:00:00").toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "2-digit" }));

  return (
    <div className="relative">
      <input
        value={q} placeholder="Quotation no. e.g. 071" autoComplete="off"
        onChange={(e) => { setQ(e.target.value); setSel(0); setOpen(true); void load(); }} onFocus={() => { void load(); if (q.trim()) setOpen(true); }} onBlur={() => setTimeout(() => setOpen(false), 150)}
        onKeyDown={(e) => {
          if (e.key === "ArrowDown") { e.preventDefault(); setSel((s) => Math.min(s + 1, hits.length - 1)); }
          else if (e.key === "ArrowUp") { e.preventDefault(); setSel((s) => Math.max(s - 1, 0)); }
          else if (e.key === "Enter" && hits[sel]) pick(hits[sel]);
          else if (e.key === "Escape") setOpen(false);
        }}
        className={`${big ? "w-full max-w-[26rem] px-4 py-2.5 text-[15px]" : "w-64 px-3 py-1.5 text-sm"} rounded-lg border border-stone-300 bg-white text-stone-900`}
      />
      {opening && (
        <div className="absolute right-0 top-full z-50 mt-1 flex w-72 items-center gap-2 rounded-lg border border-stone-300 bg-white px-3 py-2 text-sm text-stone-900 shadow-lg">
          <span className="inline-block h-3.5 w-3.5 animate-spin rounded-full border-2 border-stone-300 border-t-red-600" />
          Opening {opening}…
        </div>
      )}
      {open && q.trim() && !opening && (
        <div className="absolute right-0 top-full z-50 mt-1 max-h-96 w-[30rem] max-w-[92vw] overflow-auto rounded-lg border border-stone-400 bg-white shadow-xl">
          {!all ? <div className="px-3 py-2 text-sm text-stone-950">Loading quotations…</div>
            : hits.length === 0 ? <div className="px-3 py-2 text-sm text-stone-950">No quotation matches “{q.trim()}”</div> : hits.map((h, i) => (
            <button key={h.key} type="button" onMouseDown={(e) => { e.preventDefault(); pick(h); }} onMouseEnter={() => setSel(i)}
              className={`flex w-full items-center gap-3 px-3 py-2 text-left text-[13.5px] text-stone-950 ${i === sel ? "bg-stone-100" : "bg-white"}`}>
              <span className="w-16 shrink-0 font-semibold">{h.short}</span>
              <span className="min-w-0 flex-1 truncate">{h.client}{h.versions.length > 1 ? <span className="text-stone-500"> · {h.versions.length} versions</span> : null}</span>
              <span className="shrink-0 text-[12px]">{day(h.versions[0].quote_date)}{rateText(h.versions[0].lines) ? ` · ${rateText(h.versions[0].lines)}` : ""}</span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
