"use client";
// The total under the costing columns, drawn like the total on the costing sheet: each part with what its figure stands on, then the total and the final price box.
import { fmt } from "@/lib/costDash/format";
import { COLORS, Num, StackBar } from "./parts";
import FinalPrice from "./FinalPrice";
import type { Bag } from "./costingRows";

type Col = { key: string; title: string; inputs: Bag; result: Bag };
type Part = { key: string; label: string; value: number | null };
const mm = (v: number | null | undefined) => (v == null ? "NA" : fmt(Math.round(v * 10) / 10));
const rs = (v: number | null | undefined) => (v == null ? "NA" : fmt(Math.round(v)));
const partsOf = (c: Col) => (c.result.parts ?? []) as Part[];

/** What one part's figure stands on: the dimensions used, the weight, the metal rate. */
function facts(kind: "new_roll" | "job_work", key: string, c: Col): { dims: string; weight?: number | null; rate?: number | null; metal?: string } {
  const r = c.result, i = c.inputs;
  if (kind === "job_work") {
    if (key === "recoating") return { dims: `Dia ${mm(i.dia)} × face length ${mm(i.fl)} mm${r.coatRate != null ? ` × rate ${r.coatRate}` : ""}` };
    if (key === "grinding") return { dims: r.grindRate != null ? `rate ${r.grindRate}` : "" };
    if (key === "repair") return { dims: r.repairRate != null ? `${r.sides ?? "NA"} side(s) × Rs ${fmt(r.repairRate)}` : "" };
    return { dims: "" };
  }
  const ci = r.decided?.pipe === "Cast iron";
  if (key === "pipe") return { dims: `OD ${mm(r.od)} × thickness ${mm(r.pt)} × length ${mm(r.pipeLen)} mm (ID ${mm(r.id)})`, weight: r.pipeWeight, rate: r.pipeRate, metal: r.decided?.pipe };
  if (key === "casting") return { dims: ci ? `Flange table size ${r.flangeSize ?? "NA"} · bearing ${r.bearingSize ?? "NA"} (pipe OD ${mm(r.od)})` : `Hub/Gudgeons table up to ${r.hubRow?.upTo ?? "NA"} (pipe OD ${mm(r.od)})`, weight: ci ? r.flangeWeight : r.hubWeight, rate: ci ? r.flangeRate : r.hubRate, metal: ci ? r.flangeMetal ?? "C.S" : i.hubMetal || (i.shrinkHub ? "Steel" : "Cast iron") };
  if (key === "shaft") return { dims: `OD ${mm(r.shaftOd)} × length ${mm(r.shaftLen ?? i.shaftLen)} mm`, weight: r.shaftWeight, rate: r.shaftRate, metal: r.decided?.shaft || "by shaft OD" };
  if (key === "margin") return { dims: `${i.marginPct ?? "NA"}% on pipe + ${ci ? "flange" : "hub/gudgeons"}${r.shaftOn ? " + shaft" : ""}` };
  if (key === "coating") return { dims: `Dia ${mm(i.dia)} × face length ${mm(i.fl)} mm × Rs ${r.coatRate ?? "NA"} / 100 · thickness ${mm(r.coatThk)} mm` };
  if (key === "machining") return { dims: `Finished dia ${mm(i.dia)} mm${r.machRow ? ` · table up to ${r.machRow.upTo}` : ""}` };
  return { dims: "" };
}

export default function TotalCard({ kind, cols, focus, quoted, onSet, md = false }: {
  kind: "new_roll" | "job_work"; cols: Col[]; focus: Col; quoted: boolean; md?: boolean; onSet: (key: string, patch: Bag, typed: string | string[]) => void;
}) {
  const one = cols.length === 1;
  const metal = kind === "new_roll";   // job work has no weights or metal rates: those two columns are left out
  const keys: Part[] = [];
  for (const c of cols) for (const p of partsOf(c)) if (!keys.some((k) => k.key === p.key)) keys.push(p);
  const of = (c: Col, key: string) => partsOf(c).find((p) => p.key === key);
  const extras = ([["Sleeve", "sleeveCost"], ["Other", "otherAmount"]] as const).filter(([, f]) => cols.some((c) => c.result[f]));
  const name = (p: Part, k: number) => (
    <td>
      <i style={{ display: "inline-block", width: 9, height: 9, borderRadius: 2, marginRight: 6, background: COLORS[k] }} /><b>{p.label}</b>
      <span className="dm no-share">{facts(kind, p.key, focus).dims}</span>
    </td>
  );
  const i = focus.inputs;
  return (
    <div style={{ marginTop: 12, border: "2px solid var(--hd)", borderRadius: 10, background: "var(--card)", maxWidth: Math.max(820, 340 + cols.length * 200), overflow: "hidden" }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 10, background: "var(--hd)", color: "#fff", padding: "8px 14px" }}>
        <b style={{ fontSize: 13, letterSpacing: ".05em", textTransform: "uppercase" }}>9 · Total cost, one roller</b>
        <b style={{ fontSize: 20, whiteSpace: "nowrap" }}>Rs {rs(focus.result.total)}</b>
      </div>
      <div style={{ padding: "10px 14px", overflowX: "auto" }}>
        <StackBar parts={partsOf(focus)} colors={COLORS} />
        <table className="tt tt-why">
          <thead>
            <tr><th>Part and dimensions used</th>{one ? <>{metal ? <><th>Weight</th><th>Metal rate</th></> : null}<th style={{ textAlign: "right" }}>Rs</th></> :cols.map((c) => <th key={c.key} style={{ textAlign: "right" }}>{c.title}</th>)}</tr>
          </thead>
          <tbody>
            {keys.map((p, k) => {
              if (one) {
                const f = facts(kind, p.key, focus), v = of(focus, p.key)?.value ?? null;
                return (
                  <tr key={p.key}>
                    {name(p, k)}
                    {metal ? <td>{f.weight === undefined ? "" : f.weight == null ? "NA" : `${fmt(Math.round(f.weight))} kg`}</td> : null}
                    {metal ? <td>{f.rate === undefined ? "" : <>{f.rate == null ? "NA" : `Rs ${fmt(f.rate)}/kg`}<span className="dm">{f.metal}</span></>}</td> : null}
                    <td className={v == null ? "miss" : ""}><b>{rs(v)}</b></td>
                  </tr>
                );
              }
              return (
                <tr key={p.key}>
                  {name(p, k)}
                  {cols.map((c) => { const x = of(c, p.key), f = facts(kind, p.key, c); return (
                    <td key={c.key}><b>{x ? rs(x.value) : "—"}</b>{x && f.weight != null ? <span className="dm">{fmt(Math.round(f.weight))} kg × Rs {f.rate ?? "NA"}</span> : null}</td>
                  ); })}
                </tr>
              );
            })}
            {extras.map(([label, f]) => (
              <tr key={label}><td><b>{label}</b></td>{one ? <>{metal ? <><td /><td /></> : null}<td><b>{rs(focus.result[f])}</b></td></> : cols.map((c) => <td key={c.key}><b>{c.result[f] ? rs(c.result[f]) : "—"}</b></td>)}</tr>
            ))}
            <tr className="gt"><td>Total</td>{one ? <>{metal ? <><td /><td /></> : null}<td><b>Rs {rs(focus.result.total)}</b></td></> : cols.map((c) => <td key={c.key}><b>Rs {rs(c.result.total)}</b></td>)}</tr>
          </tbody>
        </table>
        <div className={md ? "md-box" : "no-share"}>
          {one ? null : <div style={{ marginTop: 10, fontSize: 12.5, fontWeight: 700 }}>{md ? "Want a different price? Give it here, then press Save." : `Final price for ${focus.title} (click a column to choose another)`}</div>}
          <FinalPrice key={focus.key} hint={md ? "type your price" : undefined} costing={focus.result.total} value={i.finalPrice ?? null} reason={i.finalReason ?? ""}
            onValue={(v) => onSet(focus.key, { finalPrice: v }, "finalPrice")} onReason={(v) => onSet(focus.key, { finalReason: v }, "finalReason")}
            adjMode={i.finalAdjMode ?? "set"} adjValue={i.finalAdjValue ?? null} onAdj={(m, v) => onSet(focus.key, { finalAdjMode: m, finalAdjValue: v }, "finalAdj")} />
          {quoted ? (
            <div style={{ marginTop: 10, maxWidth: 240 }}>
              <div style={{ fontSize: 11, fontWeight: 600, marginBottom: 2 }}>Quoted price (Rs)</div>
              <Num value={i.quotedPrice ?? null} placeholder="same as final price" onChange={(v) => onSet(focus.key, { quotedPrice: v }, "quotedPrice")} />
            </div>
          ) : null}
        </div>
      </div>
    </div>
  );
}
