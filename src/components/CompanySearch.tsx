"use client";
import { useRouter } from "next/navigation";
import { useMemo, useState, useTransition } from "react";

type C = { id: number; name: string; in_tally?: boolean; city?: string | null; state?: string | null };
const squash = (s: string) => s.toLowerCase().replace(/&/g, "and").replace(/[^a-z0-9]/g, "");
const words = (s: string) => {
  const raw = s.toLowerCase().replace(/&/g, " and ").split(/[^a-z0-9]+/).filter(Boolean), out: string[] = [];
  for (const w of raw) { const last = out[out.length - 1]; if (w.length === 1 && last && last.length <= 2 && /^[a-z0-9]+$/.test(last) && out.length && lastSingle(out)) out[out.length - 1] = last + w; else out.push(w); }
  return out;
};
const lastSingle = (o: string[]) => o[o.length - 1].length < 3; // "k r" -> "kr", "a b c" -> "abc"

/** Type a company name, see matches straight away, pick one to open its tracker (every enquiry, quotation, PO and invoice). */
export default function CompanySearch({ clients, big = false }: { clients: C[]; big?: boolean }) {
  const router = useRouter();
  const [q, setQ] = useState("");
  const [open, setOpen] = useState(false);
  const [sel, setSel] = useState(0);
  const [opening, setOpening] = useState<string | null>(null);
  const [, start] = useTransition();

  const index = useMemo(() => clients.map((c) => ({ c, sq: squash(c.name), w: words(c.name) })), [clients]);
  const hits = useMemo(() => {
    const qw = words(q), qs = squash(q);
    if (!qs) return [];
    const scored: { c: C; s: number }[] = [];
    for (const x of index) {
      // every typed word must start a word of the name ("kr paper" finds K R Pulp & Papers), or the letters run together inside the name
      const wordHit = qw.length > 0 && qw.every((t) => x.w.some((w) => w.startsWith(t)));
      const runHit = x.sq.includes(qs);
      if (!wordHit && !runHit) continue;
      const exact = qw.filter((t) => x.w.includes(t)).length; // whole-word matches ("kr") beat prefixes ("kraft")
      scored.push({ c: x.c, s: (x.sq.startsWith(qs) ? 0 : wordHit ? 1 : 2) * 40 + (qw.length - exact) * 2 + (qw[0] && x.w[0] === qw[0] ? 0 : 1) + (x.c.in_tally ? 0 : 0.5) });
    }
    return scored.sort((a, b) => a.s - b.s || a.c.name.localeCompare(b.c.name)).slice(0, 12).map((x) => x.c);
  }, [q, index]);

  const pick = (c: C) => {
    setOpening(c.name); setOpen(false); setQ("");
    start(() => { router.push(`/?client=${c.id}&m=all&period=all&tally=all&cols=journey,quote,po,bill`); });
    setTimeout(() => setOpening(null), 15000);
  };

  return (
    <div className="relative">
      <input
        value={q} placeholder="Search a company…" autoComplete="off"
        onChange={(e) => { setQ(e.target.value); setSel(0); setOpen(true); }}
        onFocus={() => setOpen(true)}
        onBlur={() => setTimeout(() => setOpen(false), 150)}
        onKeyDown={(e) => {
          if (e.key === "ArrowDown") { e.preventDefault(); setSel((s) => Math.min(s + 1, hits.length - 1)); }
          else if (e.key === "ArrowUp") { e.preventDefault(); setSel((s) => Math.max(s - 1, 0)); }
          else if (e.key === "Enter" && hits[sel]) pick(hits[sel]);
          else if (e.key === "Escape") setOpen(false);
        }}
        className={`${big ? "w-full max-w-[26rem] px-4 py-2.5 text-[15px]" : "w-64 px-3 py-1.5 text-sm"} rounded-lg border border-stone-300 bg-white text-stone-900 placeholder:text-stone-500`}
      />
      {opening && (
        <div className="absolute right-0 top-full z-50 mt-1 flex w-80 items-center gap-2 rounded-lg border border-stone-200 bg-white px-3 py-2 text-sm text-stone-700 shadow-lg">
          <span className="inline-block h-3.5 w-3.5 animate-spin rounded-full border-2 border-stone-300 border-t-red-600" />
          Opening {opening}…
        </div>
      )}
      {open && q.trim() && !opening && (
        <div className="absolute right-0 top-full z-50 mt-1 max-h-96 w-96 overflow-auto rounded-lg border border-stone-200 bg-white shadow-lg">
          {hits.length === 0 ? (
            <div className="px-3 py-2 text-sm text-stone-500">No company matches “{q.trim()}”</div>
          ) : (
            <>
              <div className="border-b border-stone-100 px-3 py-1 text-[11px] font-semibold uppercase tracking-wide text-stone-400">{hits.length}{hits.length === 12 ? "+" : ""} match{hits.length === 1 ? "" : "es"}</div>
              {hits.map((c, i) => (
                <button key={c.id} type="button" onMouseDown={(e) => { e.preventDefault(); pick(c); }} onMouseEnter={() => setSel(i)}
                  className={`flex w-full items-center justify-between gap-2 px-3 py-1.5 text-left text-sm ${i === sel ? "bg-red-50" : ""}`}>
                  <span className="min-w-0 flex-1 truncate font-medium text-stone-900">{c.name}{(c.city || c.state) ? <span className="ml-2 font-normal">· {[c.city, c.state].filter(Boolean).join(", ")}</span> : null}</span>
                  {c.in_tally !== undefined && <span className={`shrink-0 rounded px-1.5 text-[10.5px] font-semibold ${c.in_tally ? "bg-emerald-50 text-emerald-800" : "bg-stone-100 text-stone-600"}`}>{c.in_tally ? "Client" : "Lead"}</span>}
                </button>
              ))}
            </>
          )}
        </div>
      )}
    </div>
  );
}
