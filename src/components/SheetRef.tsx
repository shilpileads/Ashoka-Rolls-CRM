"use client";
import { FLANGE_TABLE, HUB_TABLE, MACHINING_TABLE } from "@/lib/costRules";

/**
 * Mohit's weight sheets, for reference: the hub sheet (by pipe dia), the flange sheet (by roller dia and bearing) and, when `machining` is set, the machining sheet.
 * The row the roll falls on is highlighted. Folded by default.
 */
export default function SheetRef({ kind, pipeOd, dia, bearing }: { kind: "hub" | "flange" | "machining"; pipeOd?: number; dia?: number; bearing?: string }) {
  const th = "py-1 pr-3 text-left text-[10px] font-bold uppercase tracking-wide text-stone-800";
  const td = "py-1 pr-3 tabular-nums";
  const code = Number((/232(\d\d)/.exec(bearing ?? "") ?? [])[1]) || 0;
  if (kind === "hub") {
    const hit = HUB_TABLE.findIndex(([x]) => x >= (pipeOd ?? 0));
    return (
      <details className="mt-1">
        <summary className="cursor-pointer text-[11.5px] font-semibold text-sky-800 underline">See the hub weight sheet (by pipe dia)</summary>
        <div className="mt-1 max-h-64 overflow-auto rounded-lg border border-stone-300 bg-white p-2">
          <table className="text-[11.5px] text-stone-950"><thead><tr><th className={th}>Pipe dia (mm)</th><th className={th}>Hub weight (kg)</th></tr></thead>
            <tbody>{HUB_TABLE.map(([a, b], i) => <tr key={a} className={`border-t border-stone-100 ${pipeOd && (i === hit || i === hit - 1) && hit > 0 ? "bg-amber-100 font-bold" : ""}`}><td className={td}>{a}</td><td className={td}>{b}</td></tr>)}</tbody></table>
          <div className="mt-1 text-[10.5px] text-stone-800">A pipe size between two rows (highlighted) is worked out in proportion between them.</div>
        </div>
      </details>
    );
  }
  if (kind === "flange") {
    return (
      <details className="mt-1">
        <summary className="cursor-pointer text-[11.5px] font-semibold text-sky-800 underline">See the flange weight sheet (by roller dia and bearing)</summary>
        <div className="mt-1 max-h-64 overflow-auto rounded-lg border border-stone-300 bg-white p-2">
          <table className="text-[11.5px] text-stone-950"><thead><tr><th className={th}>Roller dia</th><th className={th}>Bearing</th><th className={th}>Raw (kg)</th><th className={th}>Finished (kg)</th><th className={th}>Note</th></tr></thead>
            <tbody>{FLANGE_TABLE.map(([a, b, raw, fin, note], i) => <tr key={i} className={`border-t border-stone-100 ${dia === a && code === b ? "bg-amber-100 font-bold" : ""}`}><td className={td}>{a}</td><td className={td}>232{String(b).padStart(2, "0")}</td><td className={td}>{raw}</td><td className={td}>{fin ?? ""}</td><td className="py-1 text-stone-800">{note ?? ""}</td></tr>)}</tbody></table>
        </div>
      </details>
    );
  }
  const hit = MACHINING_TABLE.findIndex(([x]) => x >= (dia ?? 0));
  return (
    <details className="mt-1">
      <summary className="cursor-pointer text-[11.5px] font-semibold text-sky-800 underline">See the machining sheet (by roller dia)</summary>
      <div className="mt-1 max-h-64 overflow-auto rounded-lg border border-stone-300 bg-white p-2">
        <table className="text-[11.5px] text-stone-950"><thead><tr><th className={th}>Roller dia (mm)</th><th className={th}>Machining (₹)</th></tr></thead>
          <tbody>{MACHINING_TABLE.map(([a, b], i) => <tr key={a} className={`border-t border-stone-100 ${dia && i === hit ? "bg-amber-100 font-bold" : ""}`}><td className={td}>{a}</td><td className={td}>{b.toLocaleString("en-IN")}</td></tr>)}</tbody></table>
        <div className="mt-1 text-[10.5px] text-stone-800">A roller size between two rows takes the next size up.</div>
      </div>
    </details>
  );
}
