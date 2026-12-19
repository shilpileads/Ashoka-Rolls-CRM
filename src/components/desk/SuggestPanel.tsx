"use client";
import { useEffect, useState } from "react";
import type { SugGroup, SugItem } from "@/app/api/desk-suggest/route";

const TONE: Record<string, string> = { green: "bg-emerald-100 text-emerald-900", blue: "bg-sky-100 text-sky-900", amber: "bg-amber-100 text-amber-900", grey: "bg-stone-200 text-stone-700" };

/** What matches the typed words, in every folder: companies (typos, initials, city, contact people), quotations, enquiries, PIs, POs, tax invoices. */
export function useDeskSuggest(q: string): { groups: SugGroup[]; busy: boolean; flat: SugItem[] } {
  const [groups, setGroups] = useState<SugGroup[]>([]);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    const v = q.trim();
    if (v.length < 1) { setGroups([]); setBusy(false); return; }
    let alive = true, docsDone = false;
    const ac = new AbortController();
    setBusy(true);
    // 1) the companies show at once (a light, quick search) ...
    const t1 = setTimeout(async () => {
      try {
        const j = (await (await fetch(`/api/company-suggest?q=${encodeURIComponent(v)}`, { signal: ac.signal })).json()) as { items?: { id: number; name: string; in_tally: boolean; city: string | null; state: string | null; via?: string }[] };
        if (!alive || docsDone) return;
        const items: SugItem[] = (j.items ?? []).slice(0, 6).map((c) => ({ title: c.name, sub: [c.via, c.city, c.state].filter(Boolean).join(" · "), tag: c.in_tally ? "Client" : "Lead", tone: c.in_tally ? "green" : "blue", href: `/desk/companies/${c.id}` }));
        setGroups(items.length ? [{ kind: "Companies", items }] : []);
        if (!items.length) return;
        setBusy(false);
      } catch { /* the full search below still runs */ }
    }, 50);
    // 2) ... then, once you pause typing, the quotations, enquiries, PIs, POs and invoices join them (the database answers one thing at a time, so the heavy search waits for the pause)
    const t = v.length < 2 ? undefined : setTimeout(async () => {
      try { const j = (await (await fetch(`/api/desk-suggest?q=${encodeURIComponent(v)}`, { signal: ac.signal })).json()) as { groups?: SugGroup[] }; if (alive) { docsDone = true; setGroups(j.groups ?? []); } } catch { /* no suggestions */ }
      if (alive) setBusy(false);
    }, 350);
    return () => { alive = false; ac.abort(); clearTimeout(t1); if (t) clearTimeout(t); };
  }, [q]);
  return { groups, busy, flat: groups.flatMap((g) => g.items) };
}

/** Bold the typed words wherever they appear in a result. */
function Hi({ text, q }: { text: string; q: string }) {
  const words = q.split(/\s+/).filter((w) => w.length >= 2).map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));
  if (!words.length) return <>{text}</>;
  const parts = text.split(new RegExp(`(${words.join("|")})`, "ig"));
  return <>{parts.map((p, i) => (i % 2 ? <b key={i} className="rounded bg-yellow-100 text-stone-950">{p}</b> : <span key={i}>{p}</span>))}</>;
}

/** The list that drops under a search box. `onPick` gets the chosen result; `footer` is an optional last row (for example "See everything"). */
export function SuggestPanel({ groups, busy, q, sel, setSel, onPick, footer }: { groups: SugGroup[]; busy: boolean; q: string; sel: number; setSel: (n: number) => void; onPick: (it: SugItem) => void; footer?: React.ReactNode }) {
  if (q.trim().length < 1) return null;
  let k = -1;
  return (
    <div className="absolute left-0 right-0 top-full z-30 mt-1 max-h-[26rem] overflow-y-auto rounded-xl border border-stone-300 bg-white py-1 shadow-lg">
      {groups.length === 0 ? <div className="px-4 py-3 text-[13px] text-stone-600">{busy ? "Searching..." : "Nothing matches yet. Try fewer words, or just the company name."}</div> : null}
      {groups.map((g) => (
        <div key={g.kind}>
          <div className="sticky top-0 z-10 mt-1 flex items-center justify-between border-y border-red-200 bg-red-50 px-3 py-1.5 text-[12.5px] font-extrabold uppercase tracking-wider text-red-800">
            <span>{g.kind}</span><span className="rounded-full bg-white px-2 text-[11px] font-bold text-red-700">{g.items.length}</span>
          </div>
          {g.items.map((it) => {
            k++; const mine = k;
            return (
              <button key={`${g.kind}-${it.href}-${mine}`} type="button" onMouseDown={(e) => { e.preventDefault(); onPick(it); }} onMouseEnter={() => setSel(mine)}
                className={`flex w-full items-center justify-between gap-3 px-3 py-2 text-left hover:bg-stone-100 ${sel === mine ? "bg-stone-100" : ""}`}>
                <span className="min-w-0">
                  <span className="block truncate text-[14px] font-semibold text-stone-900"><Hi text={it.title} q={q} /></span>
                  {it.sub ? <span className="block truncate text-[12.5px] text-stone-600"><Hi text={it.sub} q={q} /></span> : null}
                </span>
                {it.tag ? <span className={`shrink-0 rounded-full px-2 py-0.5 text-[11.5px] font-semibold ${TONE[it.tone ?? "grey"]}`}>{it.tag}</span> : null}
              </button>
            );
          })}
        </div>
      ))}
      {groups.length && footer ? footer : null}
    </div>
  );
}
