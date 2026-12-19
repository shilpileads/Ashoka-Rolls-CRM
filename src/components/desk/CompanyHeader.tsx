"use client";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { DEFAULT_COLS } from "./cols";

const KEY = "desk-company-cols-v2";

const MIN = 72;
const tpl = (w: number[]) => w.map((x) => `${x}px`).join(" ");

const sel = "mt-1.5 w-full rounded-md border border-stone-300 bg-white px-1.5 py-1 text-[12px] font-medium normal-case tracking-normal text-stone-800 focus:border-red-500 focus:outline-none";

/**
 * The header row of the Companies table. Every column name sits on one line, with its filter right under it, so all of them line up.
 * Drag the edge of a column to change its width; the widths are remembered on this computer.
 */
export default function CompanyHeader({ grid, options }: { grid: string; options: { industry: string[]; state: string[]; mgr: string[]; market: string[] } }) {
  const router = useRouter(), path = usePathname(), sp = useSearchParams();
  const root = useRef<HTMLDivElement>(null);
  const [w, setW] = useState<number[]>(DEFAULT_COLS);
  const apply = (next: number[]) => { setW(next); root.current?.closest<HTMLElement>("[data-cols]")?.style.setProperty("--cols", tpl(next)); };
  useEffect(() => {
    try { const s = JSON.parse(localStorage.getItem(KEY) ?? "null"); if (Array.isArray(s) && s.length === DEFAULT_COLS.length && s.every((x) => typeof x === "number")) apply(s); } catch { /* defaults */ }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const drag = (i: number, e: React.PointerEvent<HTMLSpanElement>) => {
    e.preventDefault();
    const x0 = e.clientX, w0 = w[i], el = e.currentTarget;
    el.setPointerCapture(e.pointerId);
    let last = w;
    const move = (m: PointerEvent) => { const next = [...w]; next[i] = Math.max(MIN, Math.round(w0 + m.clientX - x0)); last = next; apply(next); try { localStorage.setItem(KEY, JSON.stringify(next)); } catch { /* not saved */ } };
    const up = () => { el.removeEventListener("pointermove", move); el.removeEventListener("pointerup", up); el.removeEventListener("lostpointercapture", up); try { localStorage.setItem(KEY, JSON.stringify(last)); } catch { /* not saved */ } };
    el.addEventListener("pointermove", move); el.addEventListener("pointerup", up); el.addEventListener("lostpointercapture", up);
  };
  const reset = () => { apply(DEFAULT_COLS); try { localStorage.removeItem(KEY); } catch { /* nothing to remove */ } };
  const changed = w.some((x, i) => x !== DEFAULT_COLS[i]);

  const set = (k: string, v: string) => {
    const p = new URLSearchParams(sp.toString());
    if (v) p.set(k, v); else p.delete(k);
    p.delete("n");
    const s = p.toString();
    router.replace(s ? `${path}?${s}` : path, { scroll: false });
  };
  const active = ["kind", "mgr", "industry", "state", "market", "served"].some((k) => sp.get(k));
  const Sel = ({ k, all, opts }: { k: string; all: string; opts: [string, string][] }) => (
    <select value={sp.get(k) ?? ""} onChange={(e) => set(k, e.target.value)} className={sel} aria-label={all}>
      <option value="">{all}</option>{opts.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
    </select>
  );
  // one header cell: the name on one line, the filter under it, and a grip on the right edge to change the width
  const Cell = ({ i, title, children }: { i: number; title: string; children?: React.ReactNode }) => (
    <div className="relative min-w-0">
      <div className="h-4 whitespace-nowrap leading-4">{title}</div>
      {children ?? <div className="mt-1.5 h-[27px]" />}
      <span onPointerDown={(e) => drag(i, e)} title="Drag to change the width" className="absolute -right-3 -top-2 bottom-[-8px] z-10 flex w-4 cursor-col-resize touch-none select-none items-center justify-center">
        <span className="h-5 w-[3px] rounded bg-stone-300 hover:bg-red-500" />
      </span>
    </div>
  );
  return (
    <div ref={root} className={`hidden items-start border-b border-stone-300 bg-stone-50 px-4 py-2.5 text-[11px] font-bold uppercase tracking-wide text-stone-500 ${grid}`}>
      <Cell i={0} title="Company">
        <div className="mt-1.5 flex h-[27px] items-center gap-3 normal-case tracking-normal">
          {active ? <button type="button" onClick={() => { const p = new URLSearchParams(sp.toString()); for (const k of ["kind", "mgr", "industry", "state", "market", "served", "n"]) p.delete(k); const s = p.toString(); router.replace(s ? `${path}?${s}` : path, { scroll: false }); }} className="text-[12px] font-semibold text-red-700 underline">Clear filters</button> : null}
          {changed ? <button type="button" onClick={reset} className="text-[12px] font-semibold text-stone-600 underline hover:text-red-700">Reset column widths</button> : null}
        </div>
      </Cell>
      <Cell i={1} title="Client / Lead"><Sel k="kind" all="All" opts={[["client", "Client"], ["lead", "Lead"]]} /></Cell>
      <Cell i={2} title="Sales manager"><Sel k="mgr" all="All" opts={options.mgr.map((m) => [m, m])} /></Cell>
      <Cell i={3} title="Industry"><Sel k="industry" all="All" opts={options.industry.map((m) => [m, m])} /></Cell>
      <Cell i={4} title="Location (state)"><Sel k="state" all="All" opts={options.state.map((m) => [m, m])} /></Cell>
      <Cell i={5} title="Market"><Sel k="market" all="All" opts={options.market.map((m) => [m, m])} /></Cell>
      <Cell i={6} title="Served from"><Sel k="served" all="All" opts={[["Ahmedabad", "Ahmedabad"], ["Ghaziabad", "Ghaziabad"], ["Both", "Both"]]} /></Cell>
    </div>
  );
}
