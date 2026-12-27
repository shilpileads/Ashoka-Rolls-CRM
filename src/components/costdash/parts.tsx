"use client";
import { Children, isValidElement, useEffect, useRef, useState, type ReactNode } from "react";
import type { RateLine } from "@/lib/costDash/types";
import { fmt } from "@/lib/costDash/format";

export const Card = ({ title, sub, className, id, children }: { title: ReactNode; sub?: ReactNode; className?: string; id?: string; children: ReactNode }) => (
  <div className={`card ${className ?? ""}`} id={id}><h2><span>{title}</span>{sub ? <b>{sub}</b> : null}</h2>{children}</div>
);
export const R = ({ l, tip, cls, children }: { l: ReactNode; tip?: string; cls?: string; children: ReactNode }) => (
  <tr className={cls}><td className="l" title={tip}>{l}</td><td>{children}</td></tr>
);
/** A card's rows. The cost line(s) of the section are pinned to the bottom of the card, so the costs of cards side by side line up (cards in a row are the same height). */
export function Rows({ children }: { children: ReactNode }) {
  const arr = Children.toArray(children);
  const isCost = (c: ReactNode) => isValidElement(c) && c.type === R && (c.props as { cls?: string }).cls === "cost";
  const cost = arr.filter(isCost), rest = arr.filter((c) => !isCost(c));
  if (!cost.length) return <table><tbody>{rest}</tbody></table>;
  return (
    <>
      <div className="cbody"><table><tbody>{rest}</tbody></table></div>
      <div className="cfoot"><table><tbody>{cost}</tbody></table></div>
    </>
  );
}
export const Sub = ({ children, cls }: { children: ReactNode; cls?: string }) => <tr className={`sub ${cls ?? ""}`}><td colSpan={2}>{children}</td></tr>;

/** A calculated value. NA is red when it is needed; amber when it came from a table or the rate card rather than from the enquiry. */
export function Out({ v, bad, amber, d }: { v: number | string | null | undefined; bad?: boolean; amber?: boolean; d?: number }) {
  const na = v == null || v === "NA";
  return <div className={`o${na && bad !== false ? " miss" : ""}${!na && amber ? " asm" : ""}`}>{na ? "NA" : typeof v === "number" ? fmt(v, d) : v}</div>;
}
/** A value that comes from the saved enquiry: shown, not typed here. Red NA when the enquiry does not have it. */
export const Ro = ({ v }: { v: string }) => <div className={`o${v.trim() ? "" : " miss"}`} style={{ fontWeight: 600 }}>{v.trim() ? v : "NA"}</div>;

export function Num({ value, onChange, bad, amber, placeholder, title }: { value: number | null; onChange: (v: number | null) => void; bad?: boolean; amber?: boolean; placeholder?: string; title?: string }) {
  return <input type="number" value={value ?? ""} placeholder={placeholder ?? ""} title={title} className={bad ? "miss" : amber ? "asm" : ""}
    onChange={(e) => onChange(e.target.value === "" ? null : Number.isFinite(+e.target.value) ? +e.target.value : null)} />;
}
/** The working of a figure as plain lines: the formula with the real numbers. */
export const Working = ({ title, lines }: { title: string; lines?: string[] }) => (lines && lines.length ? (
  <div style={{ margin: "10px 0 2px", padding: "8px 12px", border: "1px solid rgba(127,127,127,.35)", borderRadius: 8, background: "rgba(127,127,127,.07)", fontSize: 12.5, lineHeight: 1.65 }}>
    <div style={{ fontWeight: 700, marginBottom: 2 }}>{title}</div>
    {lines.map((l, k) => <div key={k}>{l}</div>)}
  </div>
) : null);
export const Txt = ({ value, onChange, bad, placeholder, list }: { value: string; onChange: (v: string) => void; bad?: boolean; placeholder?: string; list?: string }) => (
  <input type="text" value={value} placeholder={placeholder ?? ""} className={bad ? "miss" : ""} list={list} autoComplete={list ? "off" : undefined} onChange={(e) => onChange(e.target.value)} />
);
export const Sel = ({ value, onChange, options, bad }: { value: string; onChange: (v: string) => void; options: [string, string][]; bad?: boolean }) => (
  <select value={value} className={bad ? "miss" : ""} onChange={(e) => onChange(e.target.value)}>{options.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select>
);

const isMic = (t: string | null | undefined) => !!t && /micron|µ|\bum\b/i.test(String(t));
const upper = (t: string | null) => { if (isMic(t)) return String(t).trim(); const m = t ? String(t).match(/\d+(?:\.\d+)?/g) : null; return m ? String(Math.max(...m.map(Number))) : null; };

/** The four rate card dropdowns (roller, coating, thickness, hardness): each opens the whole rate card as aligned columns, shows only its own field once picked, and picking any row selects the whole line. Thickness can also be typed. */
/** The order the lines are listed in: the sections as they come, and inside a section every coating of one roller together, so a line added later sits with its own roller and not at the very bottom. Positions (the numbers saved on costings) never change. */
function shownOrder(lines: RateLine[], keep: number | null = null): number[] {
  const sec = new Map<string, number>(), rol = new Map<string, number>();
  lines.forEach((l, i) => { if (!sec.has(l.section)) sec.set(l.section, i); const k = l.section + "|" + l.roller; if (!rol.has(k)) rol.set(k, i); });
  const sorted = lines.map((_, i) => i).sort((a, b) => (sec.get(lines[a].section)! - sec.get(lines[b].section)!) || (rol.get(lines[a].section + "|" + lines[a].roller)! - rol.get(lines[b].section + "|" + lines[b].roller)!) || a - b);
  // the same section + roller + coating listed twice (the old Top and Bottom BDR lines are both "Press Roll - BDR" now): one is shown; the other keeps its place for costings that point at it
  const seen = new Set<string>();
  return sorted.filter((i) => { const k = `${lines[i].section}|${lines[i].roller}|${lines[i].coating}`.toLowerCase(); if (seen.has(k) && i !== keep) return false; seen.add(k); return true; });
}

export function Combo({ lines, line, field, onPick, typed, onType, bad, amber }: {
  lines: RateLine[]; line: number | null; field: "roller" | "coating" | "thickness" | "hardness"; onPick: (i: number) => void;
  typed?: number | null; onType?: (v: number | null) => void; bad?: boolean; amber?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [txt, setTxt] = useState<string | null>(null);   // what is being typed in the thickness box (kept exactly, so it can be cleared and a decimal point typed)
  const [pos, setPos] = useState({ left: 0, top: 0, maxH: 320 });
  const box = useRef<HTMLDivElement>(null), inp = useRef<HTMLInputElement>(null), list = useRef<HTMLDivElement>(null);
  const L = line != null ? lines[line] : null;
  const shown = field === "roller" ? L?.roller ?? "" : field === "coating" ? L?.coating ?? "" : field === "hardness" ? (L ? L.hardness ?? "Ask Mohit" : "")
    : typed != null ? String(typed) : L ? upper(L.thickness) ?? "Ask Mohit" : "";
  const red = bad ?? (shown === "" || shown === "Ask Mohit");
  useEffect(() => {
    const close = (ev: Event) => { if (ev.type === "scroll" && list.current && list.current.contains(ev.target as Node)) return; if (ev.type === "click" && box.current?.contains(ev.target as Node)) return; setOpen(false); };
    document.addEventListener("click", close); window.addEventListener("scroll", close, true);
    return () => { document.removeEventListener("click", close); window.removeEventListener("scroll", close, true); };
  }, []);
  const toggle = () => {
    if (!open && inp.current) { const rc = inp.current.getBoundingClientRect(), room = window.innerHeight - rc.bottom - 8; setPos({ left: Math.max(8, Math.min(rc.left, window.innerWidth - 700)), top: rc.bottom, maxH: Math.max(160, Math.min(420, room)) }); }
    setOpen(!open);
  };
  useEffect(() => { if (open) list.current?.querySelector(".sel")?.scrollIntoView({ block: "nearest" }); }, [open]);
  const typeable = field === "thickness" && !!onType;
  const typeCoat = field === "coating";   // the coating name can be typed too: it filters the list, and a name that is not there can be added to the rate card
  const q = typeCoat && txt ? txt.trim().toLowerCase() : "";
  return (
    <div className="cb" ref={box}>
      <input ref={inp} readOnly={!typeable && !typeCoat} value={(typeable || typeCoat) && txt !== null ? txt : shown} onBlur={() => setTxt(null)} placeholder={typeable ? "type or pick" : typeCoat ? "Pick, or type a new coating" : "Pick from the rate card"} className={red ? "miss" : amber ? "asm" : ""}
        onClick={(ev) => { if (typeable && (ev.nativeEvent as MouseEvent).offsetX < (ev.currentTarget.offsetWidth - 28)) return; if (typeCoat && open) return; toggle(); }}
        onChange={(e) => {
          if (typeCoat) { setTxt(e.target.value); if (!open) toggle(); return; }
          const raw = e.target.value.replace(/[^0-9.]/g, "");
          setTxt(raw); setOpen(false);
          const n = raw === "" || raw === "." ? null : Number(raw);
          onType?.(n != null && Number.isFinite(n) ? n : null);
        }} />
      {open ? (
        <div className="cbl" ref={list} style={{ left: pos.left, top: pos.top, maxHeight: pos.maxH }}>
          {shownOrder(lines, line).map((i) => { const r = lines[i]; return (q && !`${r.coating} ${r.roller}`.toLowerCase().includes(q) ? null : (
            <div key={i} className={i === line ? "sel" : ""} onClick={() => { onPick(i); if (field === "thickness") onType?.(null); setOpen(false); }}>
              <span>{r.section}</span><span>{r.roller}</span><span>{r.coating}</span><span>{r.thickness ? (isMic(r.thickness) ? r.thickness : r.thickness + " mm") : "Ask Mohit"}</span><span>{r.hardness ?? "Ask Mohit"}</span>
            </div>
          )); })}
          {field === "coating" || field === "roller" ? (
            <div onMouseDown={(ev) => { ev.preventDefault(); window.dispatchEvent(new CustomEvent("open-new-roller", { detail: { section: L?.section ?? "", roller: field === "coating" ? L?.roller ?? "" : "", coating: field === "coating" ? (txt ?? "").trim() : "" } })); setTxt(null); setOpen(false); }} style={{ display: "block", padding: "9px 12px", fontWeight: 700, color: "#075985", cursor: "pointer", borderTop: "1px solid #ddd", position: "sticky", bottom: 0, background: "#fff" }}>
              {field === "coating" ? (q ? `+ Add “${(txt ?? "").trim()}” as a new coating (it goes into the rate card)` : "+ Coating not in the list? Type it above, or add it here") : "+ Roller not in the list? Add it"}
            </div>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}

export function Chips({ items, hit, onPick }: { items: string[]; hit: number; onPick?: (i: number) => void }) {
  return <div className="chips2">{items.map((x, i) => <span key={i} className={`chp${i === hit ? " hit" : ""}`} onClick={() => onPick?.(i)}>{x}</span>)}</div>;
}

/** A table shown next to the section that uses it; open by default, can be closed. */
export function TableBox({ title, note, children }: { title: string; note?: ReactNode; children: ReactNode }) {
  return <tr><td colSpan={2} className="vis"><details open><summary className="t">{title}</summary>{note ? <div className="e">{note}</div> : null}{children}</details></td></tr>;
}

/** A card in the bottom panel: closes and opens from its header. */
export function Shut({ title, children }: { title: string; children: ReactNode }) {
  const [shut, setShut] = useState(false);
  return <div className={`card${shut ? " shut" : ""}`}><h2 title="Click to close or open" onClick={() => setShut(!shut)}><span>{title}</span></h2>{children}</div>;
}

export function StackBar({ parts, colors }: { parts: { value: number | null }[]; colors: string[] }) {
  const sum = parts.reduce((a, p) => a + (p.value ?? 0), 0);
  return <div className="stack">{parts.map((p, i) => (p.value != null && sum ? <div key={i} style={{ width: `${(p.value / sum) * 100}%`, background: colors[i] }} /> : null))}</div>;
}
export const COLORS = ["var(--c1)", "var(--c2)", "var(--c3)", "var(--c4)", "var(--c5)", "var(--c6)"];
