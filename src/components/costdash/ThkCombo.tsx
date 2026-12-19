"use client";
import { useEffect, useRef, useState } from "react";

export interface ThkOpt { label: string; v?: number | null; hint?: string; group?: boolean }

/** The pipe thickness box: you can type any value, and a list of options always opens from the arrow (the table's thickness for this pipe OD, the Cast iron minimums by dia, or back to automatic), even when the enquiry already gave a thickness. */
export default function ThkCombo({ value, placeholder, options, onChange }: { value: number | null; placeholder: string; options: ThkOpt[]; onChange: (v: number | null) => void }) {
  const [open, setOpen] = useState(false);
  const [pos, setPos] = useState({ left: 0, top: 0, width: 300, maxH: 320 });
  const box = useRef<HTMLDivElement>(null), list = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const close = (e: Event) => {
      if (e.type === "scroll" && list.current && list.current.contains(e.target as Node)) return;
      if (e.type === "click" && box.current?.contains(e.target as Node)) return;
      setOpen(false);
    };
    document.addEventListener("click", close); window.addEventListener("scroll", close, true);
    return () => { document.removeEventListener("click", close); window.removeEventListener("scroll", close, true); };
  }, []);
  const toggle = () => {
    if (!open && box.current) {
      const rc = box.current.getBoundingClientRect(), room = window.innerHeight - rc.bottom - 8;
      setPos({ left: rc.left, top: rc.bottom + 2, width: Math.max(rc.width, 340), maxH: Math.max(180, Math.min(420, room)) });
    }
    setOpen(!open);
  };
  return (
    <div className="tc" ref={box}>
      <input type="number" value={value ?? ""} placeholder={placeholder}
        onChange={(e) => onChange(e.target.value === "" ? null : Number.isFinite(+e.target.value) ? +e.target.value : null)} />
      <button type="button" className="tcb" onClick={toggle} aria-label="Show the options" title="Show the options">▾</button>
      {open ? (
        <div className="tcl" ref={list} style={{ left: pos.left, top: pos.top, width: pos.width, maxHeight: pos.maxH }}>
          {options.map((o, k) => o.group
            ? <div key={k} className="grp">{o.label}</div>
            : <div key={k} className={o.v != null && o.v === value ? "sel" : ""} onClick={() => { onChange(o.v ?? null); setOpen(false); }}><b>{o.label}</b>{o.hint ? <span>{o.hint}</span> : null}</div>)}
        </div>
      ) : null}
    </div>
  );
}
