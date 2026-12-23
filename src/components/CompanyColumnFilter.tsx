"use client";
import { useArrowPick } from "@/components/useArrowPick";
import { matchNames } from "@/lib/companyMatch";
import { useRouter, useSearchParams } from "next/navigation";
import { Fragment, useEffect, useMemo, useRef, useState, useTransition } from "react";
import { createPortal } from "react-dom";

interface C { id: number; name: string; in_tally?: boolean }

/** The ▾ in the "Company · work" column header: type part of a company name, pick it, and the tracker shows only that company's rows. The box opens above everything (it is not clipped by the frozen first column). */
export default function CompanyColumnFilter({ clients }: { clients: C[] }) {
  const router = useRouter();
  const sp = useSearchParams();
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState("");
  const [pos, setPos] = useState({ top: 0, left: 0 });
  const [, start] = useTransition();
  const btn = useRef<HTMLButtonElement>(null);
  const pop = useRef<HTMLDivElement>(null);
  const active = sp.getAll("client");
  const activeNames = clients.filter((c) => active.includes(String(c.id))).map((c) => c.name);
  const t = q.trim().toLowerCase();
  // the same order as the Companies page: existing clients first, then leads, each A to Z
  const ordered = useMemo(() => [...clients].sort((a, b) => Number(!!b.in_tally) - Number(!!a.in_tally) || a.name.toLowerCase().localeCompare(b.name.toLowerCase())), [clients]);
  const hits = useMemo(() => (t ? matchNames(ordered, t, 60) : ordered), [t, ordered]);
  const curIdx = active.length === 1 ? ordered.findIndex((c) => String(c.id) === active[0]) : -1;

  useEffect(() => {
    if (!open) return;
    const away = (e: MouseEvent) => { const n = e.target as Node; if (!pop.current?.contains(n) && !btn.current?.contains(n)) setOpen(false); };
    const esc = (e: KeyboardEvent) => { if (e.key === "Escape") setOpen(false); };
    document.addEventListener("mousedown", away); document.addEventListener("keydown", esc);
    return () => { document.removeEventListener("mousedown", away); document.removeEventListener("keydown", esc); };
  }, [open]);

  const go = (ids: string[]) => {
    const n = new URLSearchParams(sp.toString());
    n.delete("client"); n.delete("n"); n.delete("t");
    ids.forEach((i) => n.append("client", i));
    if (ids.length) { n.set("period", "all"); n.set("m", "all"); n.set("tally", "all"); n.set("t", "1"); }
    setOpen(false); setQ("");
    start(() => router.push(`/?${n.toString()}`));
  };
  const nav = useArrowPick(hits.length, (i) => go([String(hits[i].id)]), `${open}|${t}`, !t && curIdx >= 0 ? curIdx : 0);
  const toggle = () => {
    if (!open && btn.current) { const r = btn.current.getBoundingClientRect(); setPos({ top: r.bottom + 6, left: Math.max(8, Math.min(r.left, window.innerWidth - 330)) }); }
    setOpen(!open);
  };
  return (
    <>
      <button ref={btn} type="button" onClick={toggle} title="Filter by company"
        className={`ml-1 rounded px-1 align-middle text-[10px] leading-4 normal-case ${active.length ? "font-black text-red-600 hover:bg-red-100" : "text-stone-700 hover:bg-red-100"}`}>▾</button>
      {curIdx >= 0 ? (
        <span className="ml-0.5 inline-flex items-center gap-0.5 align-middle normal-case">
          <button type="button" disabled={curIdx <= 0} onClick={() => go([String(ordered[curIdx - 1].id)])} title={curIdx > 0 ? `Previous company: ${ordered[curIdx - 1].name}` : ""} className="rounded border border-stone-400 px-1 text-[11px] font-bold leading-4 text-black hover:bg-red-100 disabled:opacity-30">‹</button>
          <button type="button" disabled={curIdx >= ordered.length - 1} onClick={() => go([String(ordered[curIdx + 1].id)])} title={curIdx < ordered.length - 1 ? `Next company: ${ordered[curIdx + 1].name}` : ""} className="rounded border border-stone-400 px-1 text-[11px] font-bold leading-4 text-black hover:bg-red-100 disabled:opacity-30">›</button>
        </span>
      ) : null}
      {open && typeof document !== "undefined" && createPortal(
        <div ref={pop} style={{ position: "fixed", top: pos.top, left: pos.left, zIndex: 100000, width: 320 }}
          className="rounded-lg border-2 border-black bg-white p-2 text-left normal-case shadow-xl">
          <input autoFocus value={q} onChange={(e) => setQ(e.target.value)} onKeyDown={nav.onKeyDown} placeholder="Type a company name…"
            className="mb-1 w-full rounded border border-stone-400 px-2 py-1.5 text-[14px] font-normal text-black placeholder:text-stone-600" />
          {active.length > 0 && (
            <button type="button" onClick={() => go([])} className="mb-1 block w-full rounded bg-amber-200 px-2 py-1.5 text-left text-[13px] font-bold text-black">
              Showing {activeNames.length ? activeNames.join(", ") : `${active.length} company`} · click to show all
            </button>
          )}
          <div ref={nav.list} className="max-h-80 overflow-y-auto">
            {hits.map((c, i) => (
              <Fragment key={c.id}>
                {!t && (i === 0 || !!hits[i - 1].in_tally !== !!c.in_tally) ? <div className="sticky top-0 bg-stone-100 px-2 py-1 text-[11px] font-bold uppercase tracking-wide text-black">{c.in_tally ? "Existing clients" : "Leads"}</div> : null}
                <button type="button" onClick={() => go([String(c.id)])} data-pick={i === nav.sel ? "on" : undefined} onMouseEnter={() => nav.setSel(i)}
                  className={`${i === nav.sel ? "bg-red-50 ring-2 ring-inset ring-red-500" : ""} scroll-mt-7 block w-full truncate rounded px-2 py-1.5 text-left text-[14px] text-black hover:bg-red-50 ${active.includes(String(c.id)) ? "bg-amber-100 font-bold" : "font-normal"}`}>{c.name}</button>
              </Fragment>
            ))}
          </div>
          {t && !hits.length && <div className="px-2 py-1 text-[13px] font-normal text-black">No company matches.</div>}
        </div>, document.body)}
    </>
  );
}
