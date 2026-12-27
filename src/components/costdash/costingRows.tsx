"use client";
// Every field of the costing sheet as rows of the column view: the same boxes and drop-downs, the same formulas and rules, the same rate tables.
import { useEffect, type ReactNode } from "react";
import { adjusted, type AdjMode } from "./FinalPrice";
import { CI_MIN_THK, CI_PT_EXTRA, ciMinThk, FLANGE_CS_RATE } from "@/lib/costDash/newRoll";
import { fmt } from "@/lib/costDash/format";
import { JOB_OPTIONS, type Tables } from "@/lib/costDash/types";
import { Chips, Combo, Num, Sel, Txt } from "./parts";
import { Pickable } from "./clean";
import ThkCombo, { type ThkOpt } from "./ThkCombo";
import MetalsNote from "./MetalsNote";
import NewRollerForm from "./NewRollerForm";

/* eslint-disable @typescript-eslint/no-explicit-any */
export type Bag = any;
/** What a box or a rule is worked from: the figures of one costing, and how to change them (nothing happens when it is only being read). */
export interface Ctx { T: Tables; i: Bag; r: Bag; set: (patch: Bag, key?: string | string[]) => void; editing: boolean; typed: string[]; pick: number | null; setPick: (k: number | null) => void; canEditRates: boolean }
export interface Row { label: string; value: (i: Bag, r: Bag) => number | string | null | undefined; money?: boolean; strong?: boolean; signed?: boolean; control?: (x: Ctx) => ReactNode; rule?: (x: Ctx) => string | null | undefined; sub?: (i: Bag, r: Bag) => string | null | undefined }
export interface Group { title: string; rows: Row[]; on?: (i: Bag, r: Bag) => boolean; extra?: (x: Ctx) => ReactNode }

const part = (k: string) => (_: Bag, r: Bag) => r.parts?.find((p: Bag) => p.key === k)?.value ?? null;
export const price = (i: Bag, r: Bag) => i.finalPrice ?? r.total;
const na = (r: Bag, k: string) => !!r.na?.includes(k);

// ---- the boxes --------------------------------------------------------------------------------------------------
/** A figure of the sheet itself (dia, face length, quantity ...). */
const num = (key: string, bad?: (x: Ctx) => boolean) => (x: Ctx) => <Num value={x.i[key] ?? null} bad={bad?.(x) ?? na(x.r, key)} onChange={(v) => x.set({ [key]: v }, key)} />;
const text = (key: string) => (x: Ctx) => <Txt value={x.i[key] ?? ""} bad={na(x.r, key)} onChange={(v) => x.set({ [key]: v }, key)} />;
/** A worked-out figure that can be typed over: empty, the box shows what the rule gives. */
const typedOver = (key: string, auto: (r: Bag) => number | null | undefined, src?: (r: Bag) => boolean) => (x: Ctx) => {
  const a = auto(x.r);
  return <Num value={x.i[key] ?? null} amber={x.i[key] == null && (src ? src(x.r) : a != null)} bad={a == null && x.i[key] == null} placeholder={a != null ? String(Math.round(a * 100) / 100) : "NA"} onChange={(v) => x.set({ [key]: v }, key)} />;
};
const ov = (name: string, auto: (r: Bag) => number | null | undefined) => (x: Ctx) => {
  const typed = x.i.ov?.[name] ?? null, a = typed == null ? auto(x.r) : null;
  return <Num value={typed} amber={typed == null && a != null} bad={typed == null && a == null} placeholder={a != null ? fmt(a) : "NA"} onChange={(v) => x.set({ ov: { ...(x.i.ov ?? {}), [name]: v } }, "ov." + name)} />;
};
const stdMin = (key: string) => (x: Ctx) => <Sel value={x.i[key] ?? "Std"} options={[["Std", "Std"], ["Min", "Min"]]} onChange={(v) => x.set({ [key]: v }, key)} />;
const card = (field: "roller" | "coating" | "hardness") => (x: Ctx) => <Combo lines={x.T.rateCard} line={x.i.line} field={field} onPick={(k) => x.set({ line: k }, "line")} />;
const cardThk = (x: Ctx) => <Combo lines={x.T.rateCard} line={x.i.line} field="thickness" typed={x.i.coatThk ?? null} amber={x.r.coatThkSrc === "card"} bad={x.r.coatThkSrc !== undefined ? x.r.coatThk == null : undefined} onPick={(k) => x.set({ line: k }, "line")} onType={(v) => x.set({ coatThk: v }, "coatThk")} />;
const metal = (key: string, current: (x: Ctx) => string, options: string[]) => (x: Ctx) => (
  <span style={{ display: "inline-flex", gap: 4 }}>
    {options.map((o) => <button key={o} type="button" className={`mb big${current(x) === o ? (x.i[key] ? " act" : " sug") : ""}`} onClick={() => x.set({ [key]: x.i[key] === o ? "" : o }, key)}>{o}</button>)}
  </span>
);

const rateOf = (T: Tables, m: string) => T.metalRates.find((x) => x.metal === m)?.rate;
const hubMetalOf = (i: Bag) => i.hubMetal || (i.shrinkHub ? "Steel" : "Cast iron");
const isSteel = (_: Bag, r: Bag) => r.decided?.pipe === "Steel";
const isCI = (_: Bag, r: Bag) => r.decided?.pipe === "Cast iron";

/** The price of a column: typed, or the costing reduced / increased by rupees or a percentage (it then follows the costing). */
function PriceBox({ x }: { x: Ctx }) {
  const mode: AdjMode = x.i.finalAdjMode ?? "set", v: number | null = x.i.finalAdjValue ?? null, costing: number | null = x.r.total;
  useEffect(() => {
    if (mode === "set" || v == null) return;
    const c = adjusted(costing, mode, v);
    if (c != null && c !== x.i.finalPrice) x.set({ finalPrice: c }, "finalPrice");
  }, [costing, mode, v]); // eslint-disable-line react-hooks/exhaustive-deps
  const typed = (s: string) => (s === "" || !Number.isFinite(+s) ? null : +s);
  return (
    <span style={{ display: "flex", gap: 4 }}>
      <select aria-label="How the price is set" value={mode} style={{ width: 92, flex: "0 0 auto", paddingLeft: 4, paddingRight: 0 }} onChange={(e) => { const m = e.target.value as AdjMode; const c = m === "set" ? null : adjusted(costing, m, v); x.set({ finalAdjMode: m, finalAdjValue: m === "set" ? null : v, ...(c != null ? { finalPrice: c } : {}) }, "finalAdj"); }}>
        <option value="set">Rs</option><option value="reduce">Less Rs</option><option value="add">Add Rs</option><option value="reducePct">Less %</option><option value="addPct">Add %</option>
      </select>
      {mode === "set"
        ? <input aria-label="Price given" type="number" value={x.i.finalPrice ?? ""} placeholder="after MD's reply" onChange={(e) => x.set({ finalPrice: typed(e.target.value) }, "finalPrice")} />
        : <input aria-label="Reduce or add" type="number" min={0} value={v ?? ""} placeholder={mode.endsWith("Pct") ? "e.g. 5" : "e.g. 4000"} onChange={(e) => { const n = typed(e.target.value); x.set({ finalAdjValue: n, finalPrice: adjusted(costing, mode, n) }, ["finalAdj", "finalPrice"]); }} />}
    </span>
  );
}

/** "261 kg × Rs 95/kg Steel": what a part's figure stands on. */
const stands = (w: number | null | undefined, rate: number | null | undefined, metal?: string | null) => (w == null && rate == null ? null : `${w == null ? "NA" : fmt(Math.round(w * 10) / 10) + " kg"} × ${rate == null ? "NA" : "Rs " + fmt(rate) + "/kg"}${metal ? " " + metal : ""}`);
const mm = (v: number | null | undefined) => (v == null ? "NA" : fmt(Math.round(v * 10) / 10));
const NEW_ROLL_PARTS: Row[] = [
  { label: "Pipe", value: part("pipe"), money: true, sub: (_, r) => stands(r.pipeWeight, r.pipeRate, r.decided?.pipe), rule: (x) => `OD ${mm(x.r.od)} × thickness ${mm(x.r.pt)} × length ${mm(x.r.pipeLen)} mm (ID ${mm(x.r.id)})` },
  { label: "Hub / Gudgeons or Flange", value: part("casting"), money: true,
    sub: (i, r) => (r.decided?.pipe === "Cast iron" ? stands(r.flangeWeight, r.flangeRate, r.flangeMetal ?? "C.S") : stands(r.hubWeight, r.hubRate, i.hubMetal || (i.shrinkHub ? "Steel" : "Cast iron"))),
    rule: (x) => (x.r.decided?.pipe === "Cast iron" ? `Flange table size ${x.r.flangeSize ?? "NA"} · bearing ${x.r.bearingSize ?? "NA"} (pipe OD ${mm(x.r.od)})` : `Hub/Gudgeons table up to ${x.r.hubRow?.upTo ?? "NA"} (pipe OD ${mm(x.r.od)})`) },
  { label: "Shaft", value: part("shaft"), money: true, sub: (_, r) => (r.shaftOn ? stands(r.shaftWeight, r.shaftRate, r.decided?.shaft) : "not used"), rule: (x) => (x.r.shaftOn ? `OD ${mm(x.r.shaftOd)} × length ${mm(x.r.shaftLen ?? x.i.shaftLen)} mm` : "A flange roller has no shaft costed") },
  { label: "Value addition", value: part("margin"), money: true, sub: (i) => (i.marginPct != null ? `${i.marginPct}%` : null), rule: (x) => `${x.i.marginPct ?? "NA"}% on pipe + ${x.r.decided?.pipe === "Cast iron" ? "flange" : "hub/gudgeons"}${x.r.shaftOn ? " + shaft" : ""}` },
  { label: "Coating", value: part("coating"), money: true, sub: (_, r) => (r.coatRate != null ? `rate ${r.coatRate}` : null), rule: (x) => `Dia ${mm(x.i.dia)} × face length ${mm(x.i.fl)} mm × Rs ${x.r.coatRate ?? "NA"} / 100 · thickness ${mm(x.r.coatThk)} mm` },
  { label: "Machining", value: part("machining"), money: true, rule: (x) => `Finished dia ${mm(x.i.dia)} mm${x.r.machRow ? ` · table up to ${x.r.machRow.upTo}` : ""}` },
  { label: "Sleeve", value: (_, r) => r.sleeveCost || null, money: true },
  { label: "Other", value: (_, r) => r.otherAmount || null, money: true, sub: (i) => i.otherWhat || null },
];
const JOB_PARTS: Row[] = [
  { label: "Re-coating", value: part("recoating"), money: true, sub: (_, r) => (r.coatRate != null ? `rate ${r.coatRate}` : null) },
  { label: "Grinding", value: part("grinding"), money: true, sub: (_, r) => (r.grindRate != null ? `rate ${r.grindRate}` : null) },
  { label: "Repair", value: part("repair"), money: true, sub: (_, r) => (r.repairRate != null ? `${r.sides ?? "NA"} side(s) × Rs ${fmt(r.repairRate)}` : null) },
];

const totalGroup = (parts: Row[]): Group => ({
  title: "9 · Total cost, one roller",
  rows: [
    ...parts,
    { label: "Costing total, one roller", value: (_, r) => r.total, money: true, strong: true, rule: (x) => (x.r.total == null ? (x.r.parts?.length ? "NA because the red items are missing" : "Pick the type of work first") : (x.r.parts ?? []).map((p: Bag) => p.label).join(" + ") + (x.r.sleeveCost ? " + sleeve" : "") + (x.r.otherAmount ? " + other" : "")) },
    { label: "Final price", value: (i) => i.finalPrice ?? null, money: true, strong: true, control: (x) => <PriceBox x={x} />, rule: () => "Leave empty until the MD has seen the costing; then type the price, or choose Less / Add and give rupees or %. Empty = the costing total is quoted" },
    { label: "Reason", value: (i) => i.finalReason, control: (x) => <Txt value={x.i.finalReason ?? ""} placeholder="e.g. Mohit asked to reduce" onChange={(v) => x.set({ finalReason: v }, "finalReason")} /> },
    { label: "Quoted price", value: (i, r) => i.quotedPrice ?? price(i, r), money: true, strong: true, rule: () => "Same as the final price unless you type a different one. A new quotation takes this figure",
      control: (x) => { const f = price(x.i, x.r); return <Num value={x.i.quotedPrice ?? null} placeholder={f != null ? String(Math.round(f)) : "type the price"} onChange={(v) => x.set({ quotedPrice: v }, "quotedPrice")} />; } },
  ],
});

// ---- new roller -------------------------------------------------------------------------------------------------
const metalWhy = (x: Ctx) => {
  const byHand = x.typed.includes("pipeMetal") || x.typed.includes("shaftMetal");
  const ap = byHand ? 0 : x.i.pipeMetal || x.i.shaftMetal ? 1 : (x.r.decided?.rule ?? 0) >= 2 ? x.r.decided.rule : 0;
  return { ap, why: ap === 1 ? "written on the drawing / enquiry" : ap === 2 ? "drawing shows shrink-fitted hub/gudgeons" : ap === 3 ? "drawing shows flanges and bolts" : byHand ? "chosen by you" : x.r.decided?.pipe ? x.r.decided.why : "not decided yet" };
};
const odRule = (x: Ctx) => `${isCI(x.i, x.r) ? "Finished dia − 2 × coating + 30 mm machining" : "Finished dia − 2 × coating"}${x.i.dia != null && x.r.coatThk != null && x.r.odSrc === "rule" ? ` = ${fmt(x.i.dia)} − 2 × ${fmt(x.r.coatThk)}${isCI(x.i, x.r) ? " + " + x.r.odAllow : ""} = ${fmt(x.r.od ?? 0)}` : ""}`;
const thkRule = (x: Ctx) => (x.i.pipeThk != null ? "Typed or from the enquiry: used as given" : x.r.ptNote ? x.r.ptNote : "Average of the table range for the next size up of pipe OD");
const thkOptions = (x: Ctx): ThkOpt[] => {
  const { T, r, i } = x;
  const rg = r.ptRow?.range ? String(r.ptRow.range).split("-").map(Number) : null;
  return [
    { label: "Automatic: the rule shown with this box", v: null },
    { group: true, label: r.ptRow ? `Table: pipe OD ${fmt(r.od ?? 0)} → up to ${r.ptRow.upTo}` : r.od != null ? `Table: pipe OD ${fmt(r.od)} is above the table (largest size ${T.pipeThickness[T.pipeThickness.length - 1]?.upTo})` : "Table: needs the pipe OD first" },
    ...(rg && rg.length === 2 && rg.every(Number.isFinite) ? [{ label: `Lowest of the range: ${rg[0]} mm`, v: rg[0] }, { label: `Average of the range: ${(rg[0] + rg[1]) / 2} mm`, v: (rg[0] + rg[1]) / 2 }, { label: `Highest of the range: ${rg[1]} mm`, v: rg[1] }] : rg && rg.length === 1 && Number.isFinite(rg[0]) ? [{ label: `${rg[0]} mm`, v: rg[0] }] : []),
    { group: true, label: `Cast iron minimum by finished dia, then + ${CI_PT_EXTRA} mm` },
    ...CI_MIN_THK.map((m) => ({ label: `Dia ${m.dia}: minimum ${m.min} + ${CI_PT_EXTRA} = ${m.min + CI_PT_EXTRA} mm`, v: m.min + CI_PT_EXTRA, hint: i.dia != null && ciMinThk(i.dia) === m.min ? "this is the minimum for this roller's dia" : undefined })),
  ];
};

export function newRollGroups(): Group[] {
  return [
    { title: "Roller", rows: [
      { label: "Roller name / type", value: (_, r) => r.line?.roller, control: card("roller"), rule: () => "Picking a rate card line sets roller, coating and hardness" },
      { label: "Finished dia (mm)", value: (i) => i.dia, control: num("dia") }, { label: "Face length (mm)", value: (i) => i.fl, control: num("fl") },
      { label: "Coating name", value: (_, r) => r.coating, control: card("coating") },
      { label: "Coating thickness (mm)", value: (_, r) => r.coatThk, control: cardThk, rule: () => "From the drawing / enquiry, else the higher end of the rate card range. Type your own" },
      { label: "Coating hardness", value: (_, r) => r.hardness, control: card("hardness") },
      { label: "Bearing number", value: (i) => i.bearingNo, control: text("bearingNo") }, { label: "Bearing centre (mm)", value: (i) => i.bearingCentre, control: num("bearingCentre") },
      { label: "Bearing housing (mm)", value: (i) => i.bearingHouse, control: num("bearingHouse") }, { label: "Sleeve", value: (i) => i.sleeve, control: text("sleeve") },
      { label: "Quantity", value: (i) => i.qty, control: num("qty", () => false) },
    ], extra: (x) => (x.editing ? <NewRollerForm lines={x.T.rateCard} canEdit={x.canEditRates} onAdded={(k) => x.set({ line: k }, "line")} /> : null) },
    { title: "Metals", rows: [
      { label: "Pipe metal", value: (_, r) => r.decided?.pipe, control: metal("pipeMetal", (x) => x.i.pipeMetal || x.r.decided?.pipe, ["Steel", "Cast iron"]), rule: (x) => `${metalWhy(x).why}. Tap a button to change it; tap it again to go back to the rules` },
      { label: "Hub / Gudgeons metal", value: (i, r) => (isSteel(i, r) ? hubMetalOf(i) : "not used"), control: metal("hubMetal", (x) => hubMetalOf(x.i), ["Cast iron", "Steel"]) },
      { label: "Flange metal", value: (i, r) => (isCI(i, r) ? r.flangeMetal : "not used"), control: metal("flangeMetal", (x) => x.r.flangeMetal ?? "", ["C.S", "Cast iron"]) },
      { label: "Shaft metal", value: (_, r) => (r.shaftOn ? r.decided?.shaft : "not used"), control: metal("shaftMetal", (x) => x.i.shaftMetal, ["Steel", "Cast iron"]) },
    ], extra: (x) => {
      const { ap, why } = metalWhy(x), st = isSteel(x.i, x.r), ci = isCI(x.i, x.r);
      return (
        <>
          <MetalsNote roller={x.r.line?.roller ?? ""} coating={x.r.line?.coating ?? ""} dia={x.i.dia} fl={x.i.fl} pipe={x.r.decided.pipe} hub={st ? hubMetalOf(x.i) : ci ? "not used (flanges instead)" : ""} shaft={x.r.shaftOn ? x.r.decided.shaft : ci ? "not used (flange roller: shaft ends are part of the flanges)" : ""} why={why} thk={x.r.pt ?? null} />
          <details className="pk">
            <summary><span>How the metal is decided</span><em>{why}</em><u>see rules</u></summary>
            <ul className="rules" style={{ margin: 0, padding: 0 }}>
              <li className={ap === 1 ? "on" : ""}>1. Pipe (and shaft) material written on the drawing{ap === 1 ? " (this one)" : ""}</li>
              <li className={`clk${ap === 2 ? " on" : ""}`} onClick={() => x.set({ shrinkHub: !x.i.shrinkHub, flanges: false }, "shrinkHub")}>2. Drawing shows shrink-fitted hub/gudgeons = Steel{x.editing ? " (tap to set)" : ""}</li>
              <li className={`clk${ap === 3 ? " on" : ""}`} onClick={() => x.set({ flanges: !x.i.flanges, shrinkHub: false }, "flanges")}>3. Drawing shows flanges and bolts = Cast iron{x.editing ? " (tap to set)" : ""}</li>
              <li>4. Dia 800 and above: Cast iron pipe (about 90% of cases); dia 1200-1500 is always Cast iron</li>
              <li>5. Shell thickness above 60 mm is usually Cast iron, up to 60 mm Steel</li>
              <li>6. Below dia 800, Cast iron only in press / size press / touch / BDR / blind drill / suction rollers; any other roller is Steel</li>
            </ul>
          </details>
        </>
      );
    } },
    { title: "1 · Pipe", rows: [
      { label: "Pipe OD (mm)", value: (_, r) => r.od, control: typedOver("pipeOdOv", (r) => r.od, (r) => r.odSrc === "rule"), rule: odRule },
      { label: "Pipe OD for quotation (mm)", value: (_, r) => r.quoteOd, control: ov("quoteOd", (r) => r.quoteOd), rule: (x) => `${"The pipe OD used in this costing + 15 mm"}${x.r.quoteOd != null ? ` = ${fmt(x.r.quoteOd)}` : ""}` },
      { label: "Pipe thickness (mm)", value: (_, r) => r.pt, control: (x) => <ThkCombo value={x.i.pipeThk} placeholder={x.r.ptSrc === "table" && x.r.pt != null ? String(x.r.pt) : "auto"} options={thkOptions(x)} onChange={(v) => { x.setPick(null); x.set({ pipeThk: v }, "pipeThk"); }} />, rule: thkRule },
      { label: "Pipe ID (mm)", value: (_, r) => r.id, control: ov("pipeId", (r) => r.id), rule: () => "Pipe OD − 2 × thickness" },
      { label: "Pipe length for costing (mm)", value: (_, r) => r.pipeLen, control: ov("pipeLength", (r) => r.pipeLen), rule: (x) => `${(x.i.rulesV ?? 0) >= 1 ? "Face length + 70 mm" : "Face length"}${x.r.pipeLen != null ? ` = ${fmt(x.r.pipeLen)}` : ""}` },
      { label: "Pipe weight (kg)", value: (_, r) => r.pipeWeight, control: typedOver("pipeWeightOv", (r) => r.pipeWeight, (r) => r.pipeWeightSrc === "rule"), rule: () => "(OD − thickness) × thickness × 3.14 × 7.8 × length / 1,000,000" },
      { label: "Pipe rate (Rs/kg)", value: (_, r) => r.pipeRate, control: typedOver("pipeRateOv", (r) => r.pipeRate), rule: (x) => `Steel ${rateOf(x.T, "Steel")} (or 80), Cast iron ${rateOf(x.T, "Cast iron")} per kg` },
      { label: "Pipe cost", value: part("pipe"), money: true, strong: true, control: ov("pipeCost", (r) => r.pipeCost), rule: () => "Pipe weight × metal rate" },
    ], extra: (x) => {
      const ptIdx = x.r.ptRow ? x.T.pipeThickness.findIndex((p) => p.upTo === x.r.ptRow.upTo) : -1;
      return (
        <Pickable title="Pipe thickness table" using={x.r.ptRow ? `OD ${fmt(x.r.od ?? 0)} → ${x.r.ptRow.upTo}: ${x.r.ptRow.range ?? "NA"} mm${x.i.pipeThk != null ? ` · typed ${x.i.pipeThk}` : x.r.ptNote ? ` · taken ${x.r.pt}` : ` · avg ${x.r.pt}`}` : x.r.ptNote ? `taken ${x.r.pt}` : x.r.od != null ? `pipe OD ${fmt(x.r.od)} is above the table (largest size ${x.T.pipeThickness[x.T.pipeThickness.length - 1]?.upTo}), so type the thickness` : "needs the pipe OD first"}
          note="The rule above is taken by default. Tap a size to use the average of its range instead, tap it again to go back to the default.">
          <Chips items={x.T.pipeThickness.map((p) => `${p.upTo}: ${p.range ?? "NA"}`)} hit={x.pick != null && x.i.pipeThk != null ? x.pick : ptIdx} onPick={(k) => {
            const row = x.T.pipeThickness[k]; if (!x.editing || !row.range) return;
            if (x.pick === k) { x.setPick(null); x.set({ pipeThk: null }, "pipeThk"); } else { const a = row.range.split("-"); x.setPick(k); x.set({ pipeThk: (+a[0] + +a[1]) / 2 }, "pipeThk"); }
          }} />
          <div style={{ marginTop: 8, fontSize: 11.5, fontWeight: 700 }}>Cast iron minimum by finished dia (then + {CI_PT_EXTRA} mm){x.editing ? ": tap one to use it" : ""}</div>
          <Chips items={CI_MIN_THK.map((m) => `dia ${m.dia}: min ${m.min} → ${m.min + CI_PT_EXTRA} mm`)} hit={x.i.dia != null ? CI_MIN_THK.findIndex((m) => ciMinThk(x.i.dia as number) === m.min) : -1} onPick={(k) => { if (!x.editing) return; x.setPick(null); x.set({ pipeThk: CI_MIN_THK[k].min + CI_PT_EXTRA }, "pipeThk"); }} />
        </Pickable>
      );
    } },
    { title: "2a · Hub / Gudgeons (Steel pipe)", on: isSteel, rows: [
      { label: "Hub weight (kg)", value: (_, r) => r.hubWeight, control: typedOver("hubWeightOv", (r) => r.hubWeight, (r) => r.hubWeightSrc === "table"), rule: (x) => `Hub table, next size up of pipe OD${x.r.hubRow ? ` (${fmt(x.r.od ?? 0)} → ${x.r.hubRow.upTo}: ${x.r.hubRow.kg} kg)` : ""}` },
      { label: "Hub rate (Rs/kg)", value: (_, r) => r.hubRate, control: typedOver("hubRateOv", (r) => r.hubRate), rule: (x) => `Cast iron hub/gudgeons ${rateOf(x.T, "Cast iron hub") ?? 90}, Steel hub/gudgeons = the Steel rate` },
      { label: "Hub cost", value: (i, r) => (isSteel(i, r) ? part("casting")(i, r) : null), money: true, strong: true, control: ov("hubCost", (r) => r.hubCost), rule: () => "Hub/Gudgeons weight × rate" },
    ], extra: (x) => (
      <Pickable title="Hub/Gudgeons weight table" using={x.r.hubRow ? `OD ${fmt(x.r.od ?? 0)} → ${x.r.hubRow.upTo}: ${x.r.hubRow.kg} kg` : "needs the pipe OD first"} note="The row in use is highlighted. To use another weight, type it in the Hub weight box.">
        <Chips items={x.T.hubWeight.map((h) => `${h.upTo}: ${h.kg} kg`)} hit={x.r.hubRow ? x.T.hubWeight.findIndex((h) => h.upTo === x.r.hubRow.upTo) : -1} />
      </Pickable>
    ) },
    { title: "2b · Flange (Cast iron pipe)", on: isCI, rows: [
      { label: "Flange size", value: (_, r) => r.flangeSize, control: typedOver("flangeSizeOv", (r) => r.flangeSize), rule: () => "The table size nearest to the pipe OD" },
      { label: "Bearing size", value: (_, r) => r.bearingSize, control: typedOver("bearingSizeOv", (r) => r.bearingSize), rule: () => "Last 2 digits of the bearing number, else the standard size for the flange" },
      { label: "Flange weight, raw (kg)", value: (_, r) => r.flangeWeight, control: typedOver("flangeWeightOv", (r) => r.flangeWeight, (r) => r.flangeWeightSrc === "table"), rule: (x) => `Flange table: size ${x.r.flangeSize ?? "?"} + bearing ${x.r.bearingSize ?? "?"}${x.r.bearingSizeSrc === "rule" ? " (standard bearing size)" : ""}${x.r.flangeWeight != null ? " = " + fmt(x.r.flangeWeight) + " kg" : ""}` },
      { label: "Flange rate (Rs/kg)", value: (_, r) => r.flangeRate, control: typedOver("flangeRateOv", (r) => r.flangeRate), rule: (x) => (x.r.flangeMetal === "Cast iron" ? `Cast iron: Rs ${rateOf(x.T, "Cast iron")} per kg` : `C.S (cast steel): Rs ${FLANGE_CS_RATE} per kg`) },
      { label: "Flange cost", value: (i, r) => (isCI(i, r) ? part("casting")(i, r) : null), money: true, strong: true, control: ov("flangeCost", (r) => r.flangeCost), rule: () => "Flange weight × flange rate" },
    ], extra: (x) => (
      <Pickable title="Flange weight table" using={x.r.flangeSize ? `${x.r.flangeSize} dia · bearing ${x.r.bearingSize ?? "?"} · ${x.r.flangeWeight != null ? fmt(x.r.flangeWeight) : "NA"} kg` : "needs the pipe OD first"}
        note={`Pipe OD ${fmt(x.r.od ?? 0)} uses the ${x.r.flangeSize ?? "?"} dia rows${x.r.bearingSizeSrc === "rule" ? " (standard bearing size for this dia)" : ""}.${x.editing ? " Tap a row to use it; tap the selected row again to go back." : ""}`}>
        <div className="tw"><table className="tbl"><thead><tr><th>Dia</th><th>Bearing</th><th>Raw wt (kg)</th></tr></thead><tbody>
          {[...x.T.flangeWeight].sort((a, b) => a.size - b.size || a.bearing - b.bearing).map((f, k, arr) => {
            const first = k === 0 || arr[k - 1].size !== f.size, sel = f.size === x.r.flangeSize && f.bearing === x.r.bearingSize;
            return (
              <tr key={`${f.size}-${f.bearing}`} data-pick className={sel ? "hit" : ""} style={!sel && f.size === x.r.flangeSize ? { background: "var(--hl)" } : undefined}
                onClick={() => x.set(sel && (x.i.flangeSizeOv != null || x.i.bearingSizeOv != null) ? { flangeSizeOv: null, bearingSizeOv: null } : { flangeSizeOv: f.size, bearingSizeOv: f.bearing }, ["flangeSizeOv", "bearingSizeOv"])}>
                <td>{first ? f.size : ""}</td><td>{f.bearing}</td><td>{f.raw != null ? fmt(f.raw) : "NA"}</td>
              </tr>
            );
          })}
        </tbody></table></div>
      </Pickable>
    ) },
    { title: "4 · Shaft", on: (_, r) => !!r.shaftOn, rows: [
      { label: "Shaft dia (mm)", value: (_, r) => r.shaftOd, control: (x) => <Num value={x.i.shaftOd} bad={na(x.r, "shaftOd")} amber={x.r.shaftOdSrc === "rule"} placeholder={x.r.shaftOdSrc === "rule" && x.r.shaftOd != null ? String(x.r.shaftOd) : ""} onChange={(v) => x.set({ shaftOd: v }, "shaftOd")} />, rule: (x) => `From the drawing / enquiry, else last 2 digits of the bearing number × 6.5${x.r.shaftOd != null ? " = " + fmt(x.r.shaftOd) : ""}` },
      { label: "Shaft length (mm)", value: (i, r) => r.shaftLen ?? i.shaftLen, control: (x) => <Num value={x.i.shaftLen} bad={na(x.r, "shaftLen")} amber={x.r.shaftLenSrc === "rule"} placeholder={x.r.shaftLenSrc === "rule" && x.r.shaftLen != null ? String(x.r.shaftLen) : ""} onChange={(v) => x.set({ shaftLen: v }, "shaftLen")} />, rule: (x) => (x.r.shaftWork ?? []).slice(0, 4).join("  →  ") || "Journal steps × 2 sides + shaft inside the hub × 2 sides" },
      { label: "Shaft weight (kg)", value: (_, r) => r.shaftWeight, control: typedOver("shaftWeightOv", (r) => r.shaftWeight, (r) => r.shaftWeightSrc === "rule"), rule: () => "OD × OD × 3.14 × 7.8 × length / 4,000,000" },
      { label: "Shaft rate (Rs/kg)", value: (_, r) => r.shaftRate, control: typedOver("shaftRateOv", (r) => r.shaftRate), rule: (x) => "By the shaft OD: below 220 mm Rs 80, 220 mm and above Rs 95. Type to change it for this costing." },
      { label: "Shaft cost", value: part("shaft"), money: true, strong: true, control: ov("shaftCost", (r) => r.shaftCost), rule: () => "Shaft weight × metal rate" },
    ] },
    { title: "5 · Value addition", rows: [
      { label: "Value addition %", value: (i) => i.marginPct, control: num("marginPct", () => false), rule: () => "40% unless changed" },
      { label: "Value addition (Rs)", value: part("margin"), money: true, strong: true, control: ov("margin", (r) => r.margin), rule: (x) => `(pipe + ${isSteel(x.i, x.r) ? "hub/gudgeons" : "flange"}${x.r.shaftOn ? " + shaft" : ""}) × value addition % / 100${x.r.pipeCost != null && x.r.casting != null ? ` = (${fmt(Math.round(x.r.pipeCost))} + ${fmt(Math.round(x.r.casting))}${x.r.shaftOn ? " + " + fmt(Math.round(x.r.shaftCost ?? 0)) : ""}) × ${x.i.marginPct ?? "?"} / 100` : ""}` },
    ] },
    { title: "6 · Coating", rows: [
      { label: "Rate to use", value: (i) => i.rateUse ?? "Std", control: stdMin("rateUse"), rule: () => "Std unless Min" },
      { label: "Coating rate (Rs/sq cm)", value: (_, r) => r.coatRate, control: (x) => <Num value={x.i.coatRate} bad={na(x.r, "coatRate")} amber={x.r.coatRateSrc === "card"} placeholder={x.r.coatRateSrc === "card" && x.r.coatRate != null ? String(x.r.coatRate) : x.r.line ? "Ask Mohit" : "NA"} onChange={(v) => x.set({ coatRate: v }, "coatRate")} />, rule: () => "Rate card, Std or Min, for the picked roller line; or typed" },
      { label: "Coating cost", value: part("coating"), money: true, strong: true, control: ov("coatCost", (r) => r.coatCost), rule: (x) => `Finished dia × face length × rate / 100${x.i.dia != null && x.i.fl != null && x.r.coatRate != null ? ` = ${fmt(x.i.dia)} × ${fmt(x.i.fl)} × ${x.r.coatRate} / 100` : ""}` },
    ] },
    { title: "7 · Machining", rows: [
      { label: "Machining cost", value: part("machining"), money: true, strong: true, control: ov("machCost", (r) => r.machCost), rule: (x) => `Machining table, next size up of finished dia${x.r.machRow ? ` (${x.r.machAbove ? "above the table: largest size, " : ""}up to ${x.r.machRow.upTo}: Rs ${fmt(x.r.machRow.cost)})` : ""}` },
    ], extra: (x) => (
      <Pickable title="Machining table" using={x.i.dia == null ? "needs the finished dia" : x.r.machRow ? `dia ${fmt(x.i.dia)} → ${x.r.machAbove ? "above the table: largest size " : ""}up to ${x.r.machRow.upTo}: Rs ${fmt(x.r.machRow.cost)}` : "above the table"} note="The row in use is highlighted. To use another amount, type it in the Machining cost box.">
        <Chips items={x.T.machining.map((m) => `up to ${m.upTo}: Rs ${fmt(m.cost)}`)} hit={x.r.machRow ? x.T.machining.findIndex((m) => m.upTo === x.r.machRow.upTo) : -1} />
      </Pickable>
    ) },
    { title: "8 · Other charges", rows: [
      { label: "Sleeve cost (Rs)", value: (i) => i.sleeveCost, money: true, control: num("sleeveCost", () => false) },
      { label: "Other charges: what", value: (i) => i.otherWhat, control: text("otherWhat") },
      { label: "Other charges (Rs)", value: (i) => i.otherAmount, money: true, control: num("otherAmount", () => false), rule: () => "Optional. Left blank, nothing is added to the total." },
    ] },
    totalGroup(NEW_ROLL_PARTS),
  ];
}

// ---- job work ---------------------------------------------------------------------------------------------------
const area = (x: Ctx, rate: number | null | undefined) => `Finished dia × face length × rate / 100${x.i.dia != null && x.i.fl != null && rate != null ? ` = ${fmt(x.i.dia)} × ${fmt(x.i.fl)} × ${rate} / 100` : ""}`;
const typedRate = (key: string, rate: (r: Bag) => number | null | undefined, src: (r: Bag) => string | null | undefined, need: number, empty: (r: Bag) => string) => (x: Ctx) => {
  const s = src(x.r), v = rate(x.r);
  return <Num value={x.i[key]} bad={!!x.r.flags?.[need] && v == null} amber={s === "table" || s === "card"} placeholder={s === "typed" ? "" : v != null ? String(v) : empty(x.r)} onChange={(n) => x.set({ [key]: n }, key)} />;
};
const pickType = (key: "grindKey" | "repairKey", rows: (T: Tables) => { key: string; type: string }[]) => (x: Ctx) => (
  <Sel value={x.r[key] ?? ""} bad={!x.r[key]} options={[["", "Pick"], ...rows(x.T).map((g) => [g.key, g.type] as [string, string])]} onChange={(v) => x.set({ [key]: v || null }, key)} />
);

export function jobWorkGroups(): Group[] {
  return [
    { title: "Roller", rows: [
      { label: "Roller name / type", value: (_, r) => r.line?.roller, control: card("roller") },
      { label: "Finished dia (mm)", value: (i) => i.dia, control: num("dia") }, { label: "Face length (mm)", value: (i) => i.fl, control: num("fl") },
      { label: "Coating name", value: (_, r) => r.line?.coating, control: card("coating") },
      { label: "Coating thickness", value: (i, r) => i.coatThk ?? r.line?.thickness, control: cardThk, rule: () => "From the enquiry or the rate card. Type your own, or pick a rate card line" },
      { label: "Coating hardness", value: (_, r) => r.line?.hardness, control: card("hardness") },
      { label: "Quantity", value: (i) => i.qty, control: num("qty", () => false) },
      { label: "Cambering", value: (i) => i.cambering, control: text("cambering"), rule: () => "Ask the client for re-coating and grinding. It does not change the price" },
      { label: "Type of job work", value: (i) => (i.option != null ? JOB_OPTIONS[i.option]?.[0] : null), rule: () => "Picked from the enquiry. Tap one to change it; tap it again to clear",
        control: (x) => <div className="jwg">{JOB_OPTIONS.map((o, k) => <button key={k} type="button" className={`jwb${x.i.option === k ? " act" : ""}`} onClick={() => x.set({ option: x.i.option === k ? null : k }, "option")}>{k + 1}. {o[0]}</button>)}</div> },
    ], extra: (x) => (x.editing ? <NewRollerForm lines={x.T.rateCard} canEdit={x.canEditRates} onAdded={(k) => x.set({ line: k }, "line")} /> : null) },
    { title: "1 · Re-coating", on: (_, r) => !!r.flags?.[0], rows: [
      { label: "Rate to use", value: (i) => i.coatUse ?? "Std", control: stdMin("coatUse") },
      { label: "Coating rate (Rs/sq cm)", value: (_, r) => r.coatRate, control: typedRate("coatRate", (r) => r.coatRate, (r) => r.coatRateSrc, 0, (r) => (r.line ? "Ask Mohit" : "NA")), rule: () => "Rate card, Std or Min, for the picked roller line; or typed" },
      { label: "Re-coating cost", value: part("recoating"), money: true, strong: true, control: ov("coatCost", (r) => r.coatCost), rule: (x) => area(x, x.r.coatRate) },
    ], extra: (x) => {
      const L = x.r.line, mine = L ? x.T.rateCard.map((c, k) => [c, k] as const).filter(([c]) => c.roller === L.roller) : [];
      return (
        <Pickable title="Rate card for this roller" using={L ? `${L.coating} · ${L.thickness ? L.thickness + " mm" : "thickness: ask"} · Min ${L.min ?? "Ask"} / Std ${L.std ?? "Ask"}` : "pick the roller first"} note={x.editing ? "Tap a line to use it." : ""}>
          {L ? <table className="tbl"><thead><tr><th>Coating</th><th>Thick</th><th>Min</th><th>Std</th></tr></thead><tbody>
            {mine.map(([c, k]) => <tr key={k} data-pick="1" className={k === x.i.line ? "hit" : ""} onClick={() => x.set({ line: k }, "line")}><td>{c.coating}</td><td>{c.thickness ? c.thickness + " mm" : "Ask"}</td><td>{c.min ?? "Ask"}</td><td>{c.std ?? "Ask"}</td></tr>)}
          </tbody></table> : <div className="e">Pick the roller line first</div>}
        </Pickable>
      );
    } },
    { title: "2 · Grinding", on: (_, r) => !!r.flags?.[1], rows: [
      { label: "Grinding type", value: (_, r) => r.grind?.type, control: pickType("grindKey", (T) => T.grindingRates), rule: () => "Named roller, else by finished dia; a hand pick sticks" },
      { label: "Rate to use", value: (i) => i.grindUse ?? "Std", control: stdMin("grindUse") },
      { label: "Grinding rate (Rs/sq cm)", value: (_, r) => r.grindRate, control: typedRate("grindRate", (r) => r.grindRate, (r) => r.grindRateSrc, 1, () => "NA"), rule: () => "Grinding table, Std or Min; or typed" },
      { label: "Grinding cost", value: part("grinding"), money: true, strong: true, control: ov("grindCost", (r) => r.grindCost), rule: (x) => area(x, x.r.grindRate) },
    ], extra: (x) => {
      const row = x.T.grindingRates.find((g) => g.key === x.r.grindKey);
      return (
        <Pickable title="Grinding table" using={row ? `${row.type} · Min ${row.min} / Std ${row.std}` : "no row picked yet"} note={x.editing ? "Tap a row to use it." : ""}>
          <table className="tbl"><thead><tr><th>Type</th><th>Min</th><th>Std</th></tr></thead><tbody>
            {x.T.grindingRates.map((g) => <tr key={g.key} data-pick="1" className={g.key === x.r.grindKey ? "hit" : ""} onClick={() => x.set({ grindKey: g.key }, "grindKey")}><td>{g.type}</td><td>{g.min}</td><td>{g.std}</td></tr>)}
          </tbody></table>
        </Pickable>
      );
    } },
    { title: "3 · Repair", on: (_, r) => !!r.flags?.[2], rows: [
      { label: "Repair type", value: (_, r) => r.repair?.type, control: pickType("repairKey", (T) => T.repairRates), rule: () => "As per drawing" },
      { label: "Sides", value: (_, r) => r.sides, control: (x) => <Num value={x.i.sides} bad={x.i.sides == null} onChange={(v) => x.set({ sides: v }, "sides")} />, rule: () => "From the enquiry / drawing: never assumed" },
      { label: "Rate to use", value: (i) => i.repairUse ?? "Std", control: stdMin("repairUse") },
      { label: "Rate each side (Rs)", value: (_, r) => r.repairRate, control: typedRate("repairRate", (r) => r.repairRate, (r) => r.repairRateSrc, 2, () => "NA"), rule: () => "Repair table by type, Std or Min; or typed" },
      { label: "Other repair charges (Rs)", value: (i) => i.otherRepair, money: true, control: num("otherRepair", () => false) },
      { label: "Repair cost", value: part("repair"), money: true, strong: true, control: ov("repairCost", (r) => r.repairCost), rule: () => "Sides × rate each side + other repair charges" },
    ], extra: (x) => {
      const row = x.T.repairRates.find((g) => g.key === x.r.repairKey);
      return (
        <Pickable title="Repair table" using={row ? `${row.type} · Min ${fmt(row.min)} / Std ${fmt(row.std)}` : "no row picked yet"} note={x.editing ? "Tap a row to use it." : ""}>
          <table className="tbl"><thead><tr><th>Type</th><th>Min</th><th>Std</th></tr></thead><tbody>
            {x.T.repairRates.map((g) => <tr key={g.key} data-pick="1" className={g.key === x.r.repairKey ? "hit" : ""} onClick={() => x.set({ repairKey: g.key }, "repairKey")}><td>{g.type}</td><td>{fmt(g.min)}</td><td>{fmt(g.std)}</td></tr>)}
          </tbody></table>
        </Pickable>
      );
    } },
    totalGroup(JOB_PARTS),
  ];
}
