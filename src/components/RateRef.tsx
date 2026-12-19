"use client";
import { useEffect, useState } from "react";

export interface RefRow { roller: string; coating: string; section?: string | null; thickness?: string | null; hardness?: string | null; rate?: string | null }

/**
 * The whole rate card for reference: every roller with its coating, section, thickness, hardness and (when given) rate.
 * Opens as a wide panel over the page, so it is never squeezed into the narrow box it was opened from. Pick a row to use that coating.
 */
export default function RateRef({ rows, onPick, current }: { rows: RefRow[]; onPick?: (r: RefRow) => void; current?: string }) {
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState("");
  const hasRate = rows.some((r) => r.rate);
  const f = q.trim().toLowerCase();
  const shown = rows.filter((r) => !f || `${r.roller} ${r.coating} ${r.section ?? ""}`.toLowerCase().includes(f));
  useEffect(() => {
    if (!open) return;
    const k = (e: KeyboardEvent) => { if (e.key === "Escape") setOpen(false); };
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  }, [open]);
  const th = "whitespace-nowrap px-3 py-2 text-left text-[11px] font-bold uppercase tracking-wide text-stone-700";
  const td = "px-3 py-2 align-top";
  return (
    <>
      <button type="button" onClick={() => setOpen(true)} className="mt-1 block text-left text-[11.5px] font-semibold text-sky-800 underline">See the full list: every roller and its coating</button>
      {open && (
        <div className="fixed inset-0 z-50 flex items-start justify-center overflow-auto bg-stone-900/50 p-4 pt-10" onClick={() => setOpen(false)}>
          <div className="w-full max-w-5xl rounded-2xl border border-stone-300 bg-white shadow-2xl" onClick={(e) => e.stopPropagation()}>
            <div className="flex flex-wrap items-center gap-3 border-b border-stone-200 px-4 py-3">
              <h2 className="text-[16px] font-bold text-stone-950">Every roller and its coating</h2>
              <span className="text-[12px] text-stone-600">{shown.length} of {rows.length}</span>
              <input autoFocus value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search a roller or coating" className="ml-auto w-64 rounded-lg border border-stone-300 px-3 py-1.5 text-[13px] text-stone-950" />
              <button type="button" onClick={() => setOpen(false)} className="rounded-lg border border-stone-300 px-3 py-1.5 text-[13px] font-semibold text-stone-900 hover:border-stone-600">Close</button>
            </div>
            <div className="max-h-[70vh] overflow-auto">
              <table className="w-full border-collapse text-[13px] text-stone-950">
                <thead className="sticky top-0 bg-stone-100">
                  <tr><th className={th}>Roller</th><th className={th}>Coating</th><th className={th}>Section</th><th className={th}>Thickness (mm)</th><th className={th}>Hardness</th>{hasRate && <th className={`${th} text-right`}>Rate per sq cm</th>}</tr>
                </thead>
                <tbody>
                  {shown.map((r, i) => {
                    const on = !!current && r.coating === current;
                    return (
                      <tr key={i} onClick={onPick ? () => { onPick(r); setOpen(false); } : undefined}
                        className={`border-t border-stone-200 ${onPick ? "cursor-pointer hover:bg-amber-50" : ""} ${on ? "bg-amber-100 font-semibold" : i % 2 ? "bg-stone-50/60" : ""}`}>
                        <td className={`${td} font-medium`}>{r.roller}</td>
                        <td className={`${td} whitespace-nowrap`}>{r.coating}</td>
                        <td className={td}>{r.section ?? ""}</td>
                        <td className={`${td} whitespace-nowrap`}>{r.thickness ?? ""}</td>
                        <td className={td}>{r.hardness ?? ""}</td>
                        {hasRate && <td className={`${td} whitespace-nowrap text-right tabular-nums`}>{r.rate ?? ""}</td>}
                      </tr>
                    );
                  })}
                  {shown.length === 0 && <tr><td colSpan={6} className="px-3 py-6 text-center text-stone-700">Nothing matches.</td></tr>}
                </tbody>
              </table>
            </div>
            {onPick && <div className="border-t border-stone-200 px-4 py-2 text-[12px] text-stone-700">Click a row to use its coating.</div>}
          </div>
        </div>
      )}
    </>
  );
}
