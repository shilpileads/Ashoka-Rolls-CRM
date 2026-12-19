"use client";
import { useEffect } from "react";

/**
 * Drag the right edge of a column header to make that column narrower or wider; double-click the edge to put it back.
 * Widths are remembered in this browser, per column name.
 */
export default function ColResize({ tableId, store = "col-widths" }: { tableId: string; store?: string }) {
  useEffect(() => {
    const table = document.getElementById(tableId) as HTMLTableElement | null;
    if (!table) return;
    const read = (): Record<string, number> => { try { return JSON.parse(localStorage.getItem(store) ?? "{}"); } catch { return {}; } };
    const write = (v: Record<string, number>) => { try { localStorage.setItem(store, JSON.stringify(v)); } catch { /* private window */ } };
    const nameOf = (th: HTMLElement) => (th.dataset.col ?? th.innerText.split("\n")[0] ?? "").replace(/[▾✓]/g, "").trim().toLowerCase();

    const setWidth = (idx: number, w: number | null) => {
      for (const row of Array.from(table.rows)) {
        const cell = row.cells[idx] as HTMLTableCellElement | undefined;
        if (!cell || cell.colSpan > 1) continue;
        if (w === null) { cell.style.width = ""; cell.style.minWidth = ""; cell.style.maxWidth = ""; }
        else { cell.style.width = `${w}px`; cell.style.minWidth = `${w}px`; cell.style.maxWidth = `${w}px`; }
      }
    };

    const apply = () => {
      const head = table.tHead?.rows[table.tHead.rows.length - 1];
      if (!head) return;
      const saved = read();
      Array.from(head.cells).forEach((th, idx) => {
        const name = nameOf(th as HTMLElement);
        if (!name) return;
        if (saved[name]) setWidth(idx, saved[name]);
        if ((th as HTMLElement).querySelector(":scope > [data-rh]")) return;
        const el = th as HTMLElement;
        if (getComputedStyle(el).position === "static") el.style.position = "relative";
        const h = document.createElement("div");
        h.dataset.rh = "1";
        h.title = "Drag to resize this column · double-click to reset";
        h.style.cssText = "position:absolute;top:0;right:-3px;width:7px;height:100%;cursor:col-resize;z-index:5;user-select:none;";
        h.onmouseenter = () => { h.style.background = "rgba(220,38,38,.35)"; };
        h.onmouseleave = () => { h.style.background = ""; };
        h.ondblclick = () => { const s = read(); delete s[name]; write(s); setWidth(idx, null); };
        h.onmousedown = (ev) => {
          ev.preventDefault(); ev.stopPropagation();
          const startX = ev.clientX, startW = el.getBoundingClientRect().width;
          const move = (e: MouseEvent) => setWidth(idx, Math.max(48, Math.round(startW + e.clientX - startX)));
          const up = (e: MouseEvent) => {
            document.removeEventListener("mousemove", move); document.removeEventListener("mouseup", up);
            const s = read(); s[name] = Math.max(48, Math.round(startW + e.clientX - startX)); write(s);
          };
          document.addEventListener("mousemove", move); document.addEventListener("mouseup", up);
        };
        el.appendChild(h);
      });
    };

    apply();
    let t: ReturnType<typeof setTimeout> | null = null;
    const mo = new MutationObserver(() => { if (t) clearTimeout(t); t = setTimeout(apply, 120); });
    mo.observe(table, { childList: true, subtree: true });
    return () => { mo.disconnect(); if (t) clearTimeout(t); };
  }, [tableId, store]);
  return null;
}
