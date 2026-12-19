"use client";
import { useEffect, useRef } from "react";

/**
 * Makes the columns of the table inside it adjustable: drag the right edge of a column title. The widths are remembered on this computer for each list (`id`).
 * The table brings its own <colgroup> with the starting widths (inline `width` on each <col>) and `table-layout: fixed`.
 */
export default function ResizableTable({ id, children }: { id: string; children: React.ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  const reset = useRef<() => void>(() => {});
  useEffect(() => {
    const root = ref.current; const table = root?.querySelector("table");
    if (!root || !table) return;
    const cols = Array.from(table.querySelectorAll("col")) as HTMLTableColElement[];
    const heads = Array.from(table.querySelectorAll("thead th")) as HTMLElement[];
    const key = `cols:${id}`;
    const start = cols.map((c) => parseFloat(c.style.width) || 100);
    const w = [...start];
    const apply = () => { cols.forEach((c, i) => { c.style.width = `${w[i]}px`; }); table.style.width = `${w.reduce((t, x) => t + x, 0)}px`; };
    try { const s = JSON.parse(localStorage.getItem(key) ?? "null"); if (Array.isArray(s) && s.length === cols.length) s.forEach((v: number, i: number) => { if (v >= 48 && v <= 900) w[i] = v; }); } catch { /* start widths */ }
    apply();
    const grips: HTMLElement[] = [];
    heads.forEach((th, i) => {
      if (i >= cols.length - 1) return;                    // the buttons column keeps its width
      th.style.position = "relative";
      const g = document.createElement("div");
      g.title = "Drag to change the width of this column";
      g.style.cssText = "position:absolute;top:0;right:-3px;width:8px;height:100%;cursor:col-resize;z-index:5;user-select:none;touch-action:none";
      g.onmouseenter = () => { g.style.background = "rgba(220,38,38,.25)"; };
      g.onmouseleave = () => { g.style.background = ""; };
      g.onmousedown = (ev) => {
        ev.preventDefault();
        const x0 = ev.clientX, w0 = w[i];
        const move = (e: MouseEvent) => { w[i] = Math.max(48, Math.min(900, w0 + e.clientX - x0)); apply(); };
        const up = () => { document.removeEventListener("mousemove", move); document.removeEventListener("mouseup", up); document.body.style.cursor = ""; try { localStorage.setItem(key, JSON.stringify(w)); } catch { /* not saved */ } };
        document.body.style.cursor = "col-resize";
        document.addEventListener("mousemove", move); document.addEventListener("mouseup", up);
      };
      th.appendChild(g); grips.push(g);
    });
    reset.current = () => { start.forEach((v, i) => { w[i] = v; }); apply(); try { localStorage.removeItem(key); } catch { /* nothing saved */ } };
    return () => { grips.forEach((g) => g.remove()); };
  }, [id]);
  return (
    <div ref={ref}>
      <div className="mb-1 flex items-center justify-end gap-3 text-[12px] text-stone-600">
        <span>Drag the right edge of a column title to change its width.</span>
        <button type="button" onClick={() => reset.current()} className="font-semibold underline hover:text-red-700">Reset widths</button>
      </div>
      {children}
    </div>
  );
}
