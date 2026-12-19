"use client";
import { useEffect } from "react";
import { fmt } from "@/lib/costDash/format";

export type AdjMode = "set" | "reduce" | "add" | "reducePct" | "addPct";
const MODES: { id: AdjMode; label: string; unit: string }[] = [
  { id: "set", label: "Type final price", unit: "Rs" },
  { id: "reduce", label: "Reduce by Rs", unit: "Rs" },
  { id: "add", label: "Add Rs", unit: "Rs" },
  { id: "reducePct", label: "Reduce by %", unit: "%" },
  { id: "addPct", label: "Add %", unit: "%" },
];
/** The final price worked out from the costing and a reduction / addition (Rs or %); null while there is nothing to work out. */
export function adjusted(costing: number | null, mode: AdjMode, v: number | null): number | null {
  if (mode === "set" || costing == null || v == null || !Number.isFinite(v) || v < 0) return null;
  const x = mode === "reduce" ? costing - v : mode === "add" ? costing + v : mode === "reducePct" ? costing * (1 - v / 100) : costing * (1 + v / 100);
  return x > 0 ? Math.round(x) : null;
}

/** The price that goes on the quotation: the costing's total as worked out, and (optionally) a different price: typed, or worked out by reducing / adding an amount or a percentage, with an optional reason. The sheet says how far the final price is from the costing. */
export default function FinalPrice({ costing, value, reason, onValue, onReason, adjMode, adjValue, onAdj, hint = "after MD's reply" }: {
  costing: number | null; value: number | null; reason: string; onValue: (v: number | null) => void; onReason: (v: string) => void;
  adjMode?: AdjMode; adjValue?: number | null; onAdj?: (mode: AdjMode, v: number | null) => void; hint?: string;
}) {
  const mode: AdjMode = onAdj ? adjMode ?? "set" : "set";
  const diff = value != null && costing != null ? value - costing : null;
  const pct = diff != null && costing ? (diff / costing) * 100 : null;
  // a reduction / addition follows the costing: if the costing changes, the final price is worked out again
  useEffect(() => {
    if (mode === "set" || adjValue == null) return;
    const c = adjusted(costing, mode, adjValue);
    if (c != null && c !== value) onValue(c);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [costing, mode, adjValue]);
  const m = MODES.find((x) => x.id === mode)!;
  const pill = (on: boolean): React.CSSProperties => ({ border: on ? "2px solid var(--hd)" : "1px solid var(--line)", borderRadius: 999, padding: "3px 11px", background: on ? "var(--hd)" : "var(--card)", color: on ? "#fff" : "var(--fg)", fontWeight: 700, fontSize: 11.5, cursor: "pointer" });
  return (
    <div style={{ marginTop: 10, padding: "8px 10px", border: "2px solid var(--hd)", borderRadius: 8, background: "var(--card)" }}>
      <div style={{ fontSize: 11, fontWeight: 800, letterSpacing: ".06em", textTransform: "uppercase", color: "var(--mut)", marginBottom: 4 }}>Final price for the quotation (optional)</div>
      {onAdj ? (
        <div style={{ display: "flex", flexWrap: "wrap", gap: 6, marginBottom: 8 }}>
          {MODES.map((x) => (
            <button key={x.id} type="button" style={pill(mode === x.id)}
              onClick={() => { if (x.id === mode) return; if (x.id === "set") onAdj("set", null); else { onAdj(x.id, adjValue ?? null); const c = adjusted(costing, x.id, adjValue ?? null); if (c != null) onValue(c); } }}>
              {x.label}
            </button>
          ))}
        </div>
      ) : null}
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(180px, 1fr))", gap: 8 }}>
        <div>
          {mode === "set" ? (
            <>
              <div style={{ fontSize: 11, fontWeight: 600, marginBottom: 2 }}>Final price, one roller (Rs)</div>
              <input type="number" value={value ?? ""} placeholder={hint} className={value != null ? "asm" : ""}
                onChange={(e) => onValue(e.target.value === "" ? null : Number.isFinite(+e.target.value) ? +e.target.value : null)} />
            </>
          ) : (
            <>
              <div style={{ fontSize: 11, fontWeight: 600, marginBottom: 2 }}>{m.label.replace(/ Rs$/, "")} ({m.unit})</div>
              <input type="number" min={0} value={adjValue ?? ""} placeholder={m.unit === "%" ? "e.g. 5" : "e.g. 100000"} className={adjValue != null ? "asm" : ""}
                onChange={(e) => {
                  const v = e.target.value === "" ? null : Number.isFinite(+e.target.value) ? +e.target.value : null;
                  onAdj!(mode, v); const c = adjusted(costing, mode, v); onValue(c);
                }} />
            </>
          )}
        </div>
        <div>
          <div style={{ fontSize: 11, fontWeight: 600, marginBottom: 2 }}>Reason (optional)</div>
          <input type="text" value={reason} placeholder="e.g. repeat customer, volume discount, market rate" onChange={(e) => onReason(e.target.value)} />
        </div>
      </div>
      {mode !== "set" && costing == null ? <div style={{ fontSize: 12, marginTop: 5, color: "var(--red)" }}>The costing total is still NA, so the final price cannot be worked out yet.</div> : null}
      {mode !== "set" && costing != null && adjValue != null && value == null ? <div style={{ fontSize: 12, marginTop: 5, color: "var(--red)" }}>That reduction is more than the whole price: use a smaller amount.</div> : null}
      <div style={{ fontSize: 12, marginTop: 5, color: "var(--mut)" }}>
        {value == null
          ? mode === "set"
            ? "Leave empty to quote the price as per costing. Type a price to quote something different, or choose Reduce / Add above and just give the amount; the costing above stays as worked out."
            : "Give the amount (or %) and the final price is worked out from the costing."
          : costing == null
            ? <>Quoted price <b style={{ color: "var(--fg)" }}>Rs {fmt(Math.round(value))}</b>. The costing itself is still incomplete (NA).</>
            : <>As per costing <b style={{ color: "var(--fg)" }}>Rs {fmt(Math.round(costing))}</b> · quoted price <b style={{ color: "var(--fg)" }}>Rs {fmt(Math.round(value))}</b> · {diff === 0 ? "the same" : <b style={{ color: diff! < 0 ? "var(--red)" : "var(--ok)" }}>{diff! < 0 ? "reduced" : "increased"} by Rs {fmt(Math.abs(Math.round(diff!)))}{pct != null ? ` (${Math.abs(pct).toFixed(1)}%)` : ""}</b>}</>}
      </div>
    </div>
  );
}
