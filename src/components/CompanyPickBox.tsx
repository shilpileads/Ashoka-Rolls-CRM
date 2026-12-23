"use client";
import { useMemo, useState } from "react";

type C = { id: number; name: string; in_tally?: boolean };
const squash = (s: string) => s.toLowerCase().replace(/&/g, "and").replace(/[^a-z0-9]/g, "");
const lastSingle = (o: string[]) => o[o.length - 1].length < 3;
const words = (s: string) => {
  const raw = s.toLowerCase().replace(/&/g, " and ").split(/[^a-z0-9]+/).filter(Boolean), out: string[] = [];
  for (const w of raw) { const last = out[out.length - 1]; if (w.length === 1 && last && last.length <= 2 && out.length && lastSingle(out)) out[out.length - 1] = last + w; else out.push(w); }
  return out;
};

/** "Find a company" box with a smart drop-down: "mp board", "m p board" and "M.P. Board" all find M.P Board; the pick is handed to onPick. */
export default function CompanyPickBox({ clients, onPick, placeholder = "Find a company…", className = "" }: { clients: C[]; onPick: (c: C) => void; placeholder?: string; className?: string }) {
  const [q, setQ] = useState("");
  const [open, setOpen] = useState(false);
  const [sel, setSel] = useState(0);
  const index = useMemo(() => clients.map((c) => ({ c, sq: squash(c.name), w: words(c.name) })), [clients]);
  const hits = useMemo(() => {
    const qw = words(q), qs = squash(q);
    if (!qs) return [];
    const scored: { c: C; s: number }[] = [];
    for (const x of index) {
      const wordHit = qw.length > 0 && qw.every((t) => x.w.some((w) => w.startsWith(t)));
      const runHit = x.sq.includes(qs);
      if (!wordHit && !runHit) continue;
      const exact = qw.filter((t) => x.w.includes(t)).length;
      scored.push({ c: x.c, s: (x.sq.startsWith(qs) ? 0 : wordHit ? 1 : 2) * 40 + (qw.length - exact) * 2 + (qw[0] && x.w[0] === qw[0] ? 0 : 1) + (x.c.in_tally ? 0 : 0.5) });
    }
    return scored.sort((a, b) => a.s - b.s || a.c.name.localeCompare(b.c.name)).slice(0, 10).map((x) => x.c);
  }, [q, index]);
  const pick = (c: C) => { onPick(c); setQ(""); setOpen(false); };
  return (
    <div className="relative">
      <input value={q} placeholder={placeholder} autoComplete="off" className={className}
        onChange={(e) => { setQ(e.target.value); setSel(0); setOpen(true); }} onFocus={() => setOpen(true)} onBlur={() => setTimeout(() => setOpen(false), 150)}
        onKeyDown={(e) => {
          if (e.key === "ArrowDown") { e.preventDefault(); setSel((s) => Math.min(s + 1, hits.length - 1)); }
          else if (e.key === "ArrowUp") { e.preventDefault(); setSel((s) => Math.max(s - 1, 0)); }
          else if (e.key === "Enter" && hits[sel]) { e.preventDefault(); pick(hits[sel]); }
          else if (e.key === "Escape") setOpen(false);
        }} />
      {open && q.trim() && (
        <div className="absolute left-0 top-full z-50 mt-1 max-h-80 w-80 max-w-[85vw] overflow-auto rounded-lg border border-stone-200 bg-white shadow-lg">
          {hits.length === 0 ? <div className="px-3 py-2 text-sm text-stone-500">No company matches “{q.trim()}”</div> : hits.map((c, i) => (
            <button key={c.id} type="button" onMouseDown={(e) => { e.preventDefault(); pick(c); }} onMouseEnter={() => setSel(i)} className={`flex w-full items-center justify-between gap-2 px-3 py-1.5 text-left text-sm ${i === sel ? "bg-red-50" : ""}`}>
              <span className="min-w-0 flex-1 truncate font-medium text-stone-900">{c.name}</span>
              {c.in_tally !== undefined && <span className={`shrink-0 rounded px-1.5 text-[10.5px] font-semibold ${c.in_tally ? "bg-emerald-50 text-emerald-800" : "bg-stone-100 text-stone-600"}`}>{c.in_tally ? "Client" : "Lead"}</span>}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
