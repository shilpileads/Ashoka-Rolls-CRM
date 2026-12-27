"use client";
import { useCallback, useState } from "react";
import { CI_MIN_THK, CI_PT_EXTRA, ciMinThk, costNewRoll, FLANGE_CS_RATE, NEW_ROLL_MARGIN } from "@/lib/costDash/newRoll";
import { fmt } from "@/lib/costDash/format";
import type { Metal, NewRollInput, Tables } from "@/lib/costDash/types";
import { Chips, COLORS, Combo, Num, Ro, Sel, StackBar, Txt } from "./parts";
import { CleanHead, Dock, F, Fields, Pickable, Sec } from "./clean";
import MetalsNote from "./MetalsNote";
import ThkCombo, { type ThkOpt } from "./ThkCombo";
import FinalPrice from "./FinalPrice";
import { againstOriginal, headCosts, headTotals, useVersions, ReviseLink, Was } from "./CostingCompare";
import type { Section } from "@/lib/costDash/versions";
import NewRollerForm from "./NewRollerForm";
import { CostBar, useCosting, useDark, type BarProps } from "./useCosting";

const BLANK: Omit<NewRollInput, "client" | "contact" | "enquiryNo" | "salesManager" | "drawingNo"> = {
  line: null, qty: null, dia: null, fl: null, coatThk: null, coatRate: null, rateUse: "Std",
  bearingNo: "", bearingCentre: null, bearingHouse: null, sleeve: "", pipeMetal: "", hubMetal: "", shaftMetal: "", shrinkHub: false, flanges: false,
  pipeThk: null, rawFinish: "", shaftOd: null, shaftLen: null, marginPct: NEW_ROLL_MARGIN, sleeveCost: null, otherWhat: "", otherAmount: null,
};

function MetalPick<T extends string>({ label, bad, faded, suggested, value, opts, onPick }: { label: string; bad?: boolean; faded?: boolean; suggested?: boolean; value: T | ""; opts: [T, string][]; onPick: (m: T | "") => void }) {
  return (
    <div style={faded ? { opacity: 0.35 } : undefined}>
      <div className={bad ? "miss" : ""} style={{ fontWeight: 700, fontSize: 11, marginBottom: 3, display: "inline-block" }}>{label}</div>
      <div style={{ display: "flex", gap: 4 }}>
        {opts.map(([v, l]) => <button key={v} type="button" className={`mb big${value === v ? (suggested ? " sug" : " act") : ""}`} onClick={() => onPick(value === v ? "" : v)}>{l}</button>)}
      </div>
    </div>
  );
}

/** The clean costing sheet: the same sections, the same numbers and the same boxes as the detailed sheet, laid out for reading and for a phone. Everything can still be changed here. */
export default function NewRollClean({ tables: T, initial, initialTyped, bar, picked }: { tables: Tables; initial: NewRollInput; initialTyped: string[]; bar: BarProps; picked: string }) {
  const compute = useCallback((i: NewRollInput) => costNewRoll(i, T), [T]);
  const blank = { ...BLANK, client: initial.client, contact: initial.contact, enquiryNo: initial.enquiryNo, salesManager: initial.salesManager, drawingNo: initial.drawingNo } as NewRollInput;
  const c = useCosting<NewRollInput, ReturnType<typeof costNewRoll>>({ initial, blank, initialTyped, compute, props: bar });
  const { inputs: i, result: r, set } = c;
  const [dark, toggleDark] = useDark();
  const [pick, setPick] = useState<number | null>(null);
  const st = r.decided.pipe === "Steel", ci = r.decided.pipe === "Cast iron";
  const na = (k: string) => r.na.includes(k);
  const rateOf = (m: string) => T.metalRates.find((x) => x.metal === m)?.rate;
  const OvNum = (k: string, auto: number | null) => (
    <Num value={i.ov?.[k] ?? null} amber={i.ov?.[k] == null && auto != null} bad={i.ov?.[k] == null && auto == null} placeholder={auto != null ? fmt(auto) : "NA"}
      onChange={(v) => set({ ov: { ...(i.ov ?? {}), [k]: v } }, "ov." + k)} />
  );
  const ptIdx = r.ptRow ? T.pipeThickness.indexOf(r.ptRow) : -1;
  const ptHit = pick != null && i.pipeThk != null ? pick : ptIdx;
  const mIdx = r.machRow ? T.machining.indexOf(r.machRow) : -1;
  const hIdx = r.hubRow ? T.hubWeight.indexOf(r.hubRow) : -1;
  // the pipe thickness options: always there, whether or not the enquiry gave a thickness
  const rg = r.ptRow?.range ? r.ptRow.range.split("-").map(Number) : null;
  const thkOpts: ThkOpt[] = [
    { label: "Automatic: the rule shown under the box", v: null },
    { group: true, label: r.ptRow ? `Table: pipe OD ${fmt(r.od ?? 0)} → up to ${r.ptRow.upTo}` : r.od != null ? `Table: pipe OD ${fmt(r.od)} is above the table (largest size ${T.pipeThickness[T.pipeThickness.length - 1]?.upTo})` : "Table: needs the pipe OD first" },
    ...(rg && rg.length === 2 && rg.every(Number.isFinite) ? [{ label: `Lowest of the range: ${rg[0]} mm`, v: rg[0] }, { label: `Average of the range: ${(rg[0] + rg[1]) / 2} mm`, v: (rg[0] + rg[1]) / 2 }, { label: `Highest of the range: ${rg[1]} mm`, v: rg[1] }] : rg && rg.length === 1 && Number.isFinite(rg[0]) ? [{ label: `${rg[0]} mm`, v: rg[0] }] : []),
    { group: true, label: `Cast iron minimum by finished dia, then + ${CI_PT_EXTRA} mm` },
    ...CI_MIN_THK.map((x) => ({ label: `Dia ${x.dia}: minimum ${x.min} + ${CI_PT_EXTRA} = ${x.min + CI_PT_EXTRA} mm`, v: x.min + CI_PT_EXTRA, hint: i.dia != null && ciMinThk(i.dia) === x.min ? "this is the minimum for this roller's dia" : undefined })),
  ];
  const byHand = c.typed.includes("pipeMetal") || c.typed.includes("shaftMetal");
  const ap = byHand ? 0 : i.pipeMetal || i.shaftMetal ? 1 : r.decided.rule >= 2 ? r.decided.rule : 0;
  const total = i.finalPrice ?? r.total;
  const kept = useVersions(bar.enquiryId, bar.rollId, false, c.saved + c.status);
  const baseNote = i.finalPrice != null && r.total != null ? `As per costing: Rs ${fmt(Math.round(r.total))}` : undefined;
  const totalNote = [baseNote, againstOriginal(kept.original, r.total)].filter(Boolean).join(" · ") || undefined;
  const approved = c.status === "approved";
  const was = (sec: Section) => <Was kind="new_roll" sec={sec} inputs={i} result={r} state={kept} />;   // what changed, inside its own section
  const heads = (label: string) => headCosts("new_roll", i, r, kept, label);   // one total per costing in the section headings
  const metalWhy = ap === 1 ? "written on the drawing / enquiry" : ap === 2 ? "drawing shows shrink-fitted hub/gudgeons" : ap === 3 ? "drawing shows flanges and bolts" : byHand ? "chosen by you" : r.decided.pipe ? r.decided.why : "not decided yet";

  return (
    <div className={`cd clean${dark ? " dark" : ""}`}>
      <datalist id="cd-contacts">{(bar.contactOptions ?? []).map((o) => <option key={o} value={o} />)}</datalist>
      <CostBar p={bar} status={c.status} saved={c.saved} savedAt={c.savedAt} onSave={c.saveNow} err={c.err} total={total} onApprove={c.approve} onUnapprove={c.unapprove} onClear={c.clear} dark={dark} onDark={toggleDark} />
      <CleanHead totals={headTotals("new_roll", i, r, kept)} company={i.client} clientKind={bar.clientKind} work="New roller" total={total} totalNote={totalNote} approvedBy={approved ? bar.approvedBy ?? "MD" : null} approvedAt={bar.approvedAtTxt}
        contact={i.contact} onContact={(v) => set({ contact: v }, "contact")} date={i.enquiryNo} manager={i.salesManager} drawings={bar.drawings ?? []} enquiryId={bar.enquiryId} edit={bar.enqEdit}
        otherLines={bar.rolls.filter((x) => x.id !== bar.rollId).map((x) => x.label.replace(/^Roller line /, "Line "))}>
        <Fields>
        <F l="Roller name / type"><Combo lines={T.rateCard} line={i.line} field="roller" onPick={(x) => set({ line: x }, "line")} /></F>
        <F l="Finished dia (mm)"><Num value={i.dia} bad={na("dia")} onChange={(v) => set({ dia: v }, "dia")} /></F>
        <F l="Face length (mm)"><Num value={i.fl} bad={na("fl")} onChange={(v) => set({ fl: v }, "fl")} /></F>
        <F l="Coating name"><Combo lines={T.rateCard} line={i.line} field="coating" onPick={(x) => set({ line: x }, "line")} /></F>
        <F l="Coating thickness (mm)" tip="From the drawing / enquiry, else the higher end of the rate card range. Type your own."><Combo lines={T.rateCard} line={i.line} field="thickness" typed={i.coatThk} amber={r.coatThkSrc === "card"} bad={r.coatThk == null} onPick={(x) => set({ line: x }, "line")} onType={(v) => set({ coatThk: v }, "coatThk")} /></F>
        <F l="Coating hardness"><Combo lines={T.rateCard} line={i.line} field="hardness" onPick={(x) => set({ line: x }, "line")} /></F>
        <F l="Bearing number"><Txt value={i.bearingNo} bad={na("bearingNo")} onChange={(v) => set({ bearingNo: v }, "bearingNo")} /></F>
        <F l="Bearing centre (mm)"><Num value={i.bearingCentre} bad={na("bearingCentre")} onChange={(v) => set({ bearingCentre: v }, "bearingCentre")} /></F>
        <F l="Bearing housing (mm)"><Num value={i.bearingHouse} bad={na("bearingHouse")} onChange={(v) => set({ bearingHouse: v }, "bearingHouse")} /></F>
        <F l="Sleeve"><Txt value={i.sleeve} bad={na("sleeve")} onChange={(v) => set({ sleeve: v }, "sleeve")} /></F>
        <F l="Quantity"><Num value={i.qty} onChange={(v) => set({ qty: v }, "qty")} /></F>
        </Fields>
        <NewRollerForm lines={T.rateCard} canEdit={bar.canApprove} onAdded={(x) => set({ line: x }, "line")} />
      </CleanHead>
      {picked ? <div className="note" style={{ paddingLeft: 0 }}>Picked automatically: {picked}</div> : null}
      {was("main")}


      <Sec showHint title="Metals" hint={`Pipe metal: ${r.decided.pipe || "not decided"} (${metalWhy}). Tap a button to change it; tap it again to go back to the rules.`}>
        <div className="mt3">
          <MetalPick label="Pipe metal" suggested={!i.pipeMetal && !!r.decided.pipe} bad={!r.decided.pipe} value={i.pipeMetal || r.decided.pipe} opts={[["Steel", "Steel"], ["Cast iron", "Cast iron"]]} onPick={(m) => set({ pipeMetal: m }, "pipeMetal")} />
          <MetalPick<Metal> label={ci ? "Hub/Gudgeons metal (not used: flanges)" : "Hub/Gudgeons metal"} faded={ci} suggested={!i.hubMetal && !ci} value={ci ? "" : i.hubMetal || (i.shrinkHub ? "Steel" : "Cast iron")} opts={[["Cast iron", "Cast iron"], ["Steel", "Steel"]]} onPick={(m) => set({ hubMetal: m }, "hubMetal")} />
          <MetalPick<"C.S" | "Cast iron"> label={st ? "Flange metal (not used: hub/gudgeons)" : "Flange metal"} faded={st} suggested={!i.flangeMetal && ci} value={st ? "" : r.flangeMetal ?? ""} opts={[["C.S", "C.S"], ["Cast iron", "Cast iron"]]} onPick={(m) => set({ flangeMetal: m }, "flangeMetal")} />
          <MetalPick label="Shaft metal" faded={!r.shaftOn} bad={r.shaftOn && !r.decided.shaft} suggested={!i.shaftMetal && !!r.decided.shaft} value={i.shaftMetal || r.decided.shaft} opts={[["Steel", "Steel"], ["Cast iron", "Cast iron"]]} onPick={(m) => set({ shaftMetal: m }, "shaftMetal")} />
        </div>
        <MetalsNote roller={r.line?.roller ?? ""} coating={r.line?.coating ?? ""} dia={i.dia} fl={i.fl} pipe={r.decided.pipe} hub={st ? (i.hubMetal || (i.shrinkHub ? "Steel" : "Cast iron")) : ci ? "not used (flanges instead)" : ""} shaft={r.shaftOn ? r.decided.shaft : ci ? "not used (flange roller: shaft ends are part of the flanges)" : ""} why={metalWhy} thk={r.pt ?? null} />
        <details className="pk">
          <summary><span>How the metal is decided</span><em>{metalWhy}</em><u>see rules</u></summary>
          <ul className="rules" style={{ margin: 0, padding: 0 }}>
            <li className={ap === 1 ? "on" : ""}>1. Pipe (and shaft) material written on the drawing{ap === 1 ? " (this one)" : ""}</li>
            <li className={`clk${ap === 2 ? " on" : ""}`} onClick={() => set({ shrinkHub: !i.shrinkHub, flanges: false }, "shrinkHub")}>2. Drawing shows shrink-fitted hub/gudgeons = Steel (tap to set)</li>
            <li className={`clk${ap === 3 ? " on" : ""}`} onClick={() => set({ flanges: !i.flanges, shrinkHub: false }, "flanges")}>3. Drawing shows flanges and bolts = Cast iron (tap to set)</li>
            <li>4. Dia 800 and above: Cast iron pipe (about 90% of cases); dia 1200-1500 is always Cast iron</li>
            <li>5. Shell thickness above 60 mm is usually Cast iron, up to 60 mm Steel</li>
            <li>6. Below dia 800, Cast iron only in press / size press / touch / BDR / blind drill / suction rollers; any other roller is Steel</li>
          </ul>
        </details>
      </Sec>

      <Sec n="1" title="Pipe" costs={heads("Pipe cost")} cost={r.pipeCost} hint={`OD: finished dia − 2 × coating${ci ? " + 30 machining" : ""}${i.dia != null && r.coatThk != null && r.odSrc === "rule" ? ` = ${fmt(i.dia)} − 2 × ${fmt(r.coatThk)}${ci ? " + " + r.odAllow : ""} = ${fmt(r.od ?? 0)}` : ""}
Thickness: ${i.pipeThk != null ? `${i.pipeThk} mm (typed or from the enquiry)` : r.ptNote ? r.ptNote : "average of the table range for the next size up of pipe OD"}
Length: ${(i.rulesV ?? 0) >= 1 ? "face length + 70 mm" : "face length"}${r.pipeLen != null ? " = " + fmt(r.pipeLen) : ""}
Weight = (OD − thickness) × thickness × 3.14 × 7.8 × length / 1,000,000, then × metal rate`}>
        <Fields>
          <F l="Pipe OD (mm)" rule={`${ci ? "Finished dia − 2 × coating + 30 mm machining" : "Finished dia − 2 × coating"}${i.dia != null && r.coatThk != null && r.odSrc === "rule" ? ` = ${fmt(i.dia)} − 2 × ${fmt(r.coatThk)}${ci ? " + " + r.odAllow : ""} = ${fmt(r.od ?? 0)}` : ""}`} tip={`Finished dia − 2 × coating thickness${ci ? " + 30 mm machining (Cast iron)" : ""}`}><Num value={i.pipeOdOv ?? null} amber={r.odSrc === "rule"} bad={r.od == null} placeholder={r.od != null ? String(r.od) : "NA"} onChange={(v) => set({ pipeOdOv: v }, "pipeOdOv")} /></F>
          <F l="Pipe OD for quotation (mm)" rule={`${"The pipe OD used in this costing + 15 mm"}${r.quoteOd != null ? ` = ${fmt(r.quoteOd)}` : ""}`} tip="The pipe OD on this sheet plus 15 mm. The quotation picks this one up; nothing is printed about the 15 mm. Type to change it.">{OvNum("quoteOd", i.ov?.quoteOd == null ? r.quoteOd : null)}</F>
          <F l="Pipe thickness (mm)" rule={i.pipeThk != null ? "Typed or from the enquiry: used as given" : r.ptNote ? r.ptNote : "Average of the table range for the next size up of pipe OD"}><ThkCombo value={i.pipeThk} placeholder={r.ptSrc === "table" && r.pt != null ? String(r.pt) : "auto"} options={thkOpts} onChange={(v) => { setPick(null); set({ pipeThk: v }, "pipeThk"); }} /></F>
          <F l="Pipe ID (mm)" rule={"Pipe OD − 2 × thickness"}>{OvNum("pipeId", i.ov?.pipeId == null ? r.id : null)}</F>
          <F l="Pipe length for costing (mm)" rule={`${(i.rulesV ?? 0) >= 1 ? "Face length + 70 mm" : "Face length"}${r.pipeLen != null ? ` = ${fmt(r.pipeLen)}` : ""}`} tip="Face length + 70 mm. Used to weigh the pipe. Type to change it.">{OvNum("pipeLength", i.ov?.pipeLength == null ? r.pipeLen : null)}</F>
          <F l="Pipe weight (kg)" rule={"(OD − thickness) × thickness × 3.14 × 7.8 × length / 1,000,000"}><Num value={i.pipeWeightOv ?? null} amber={r.pipeWeightSrc === "rule"} bad={r.pipeWeight == null} placeholder={r.pipeWeight != null ? fmt(r.pipeWeight) : "NA"} onChange={(v) => set({ pipeWeightOv: v }, "pipeWeightOv")} /></F>
          <F l="Metal rate (Rs/kg)" rule={`Steel ${rateOf("Steel")} (or 80), Cast iron ${rateOf("Cast iron")} per kg`} tip="Steel 95 or 80, Cast iron 115"><Num value={i.pipeRateOv ?? null} amber={i.pipeRateOv == null && r.pipeRate != null} bad={r.pipeRate == null} placeholder={r.pipeRate != null ? String(r.pipeRate) : "NA"} onChange={(v) => set({ pipeRateOv: v }, "pipeRateOv")} /></F>
          <F l="Pipe cost (Rs)" rule={"Pipe weight × metal rate"}>{OvNum("pipeCost", i.ov?.pipeCost == null ? r.pipeCost : null)}</F>
        </Fields>
        <Pickable title="Pipe thickness table" using={r.ptRow ? `OD ${fmt(r.od ?? 0)} → ${r.ptRow.upTo}: ${r.ptRow.range ?? "NA"} mm${i.pipeThk != null ? ` · typed ${i.pipeThk}` : r.ptNote ? ` · taken ${r.pt}` : ` · avg ${r.pt}`}` : r.ptNote ? `taken ${r.pt}` : r.od != null ? `pipe OD ${fmt(r.od)} is above the table (largest size ${T.pipeThickness[T.pipeThickness.length - 1]?.upTo}), so type the thickness` : "needs the pipe OD first"}
          note="The rule above is taken by default. Tap a size to use the average of its range instead, tap it again to go back to the default.">
          <Chips items={T.pipeThickness.map((x) => `${x.upTo}: ${x.range ?? "NA"}`)} hit={ptHit} onPick={(k) => {
            const row = T.pipeThickness[k]; if (!row.range) return;
            if (pick === k) { setPick(null); set({ pipeThk: null }, "pipeThk"); } else { const a = row.range.split("-"); setPick(k); set({ pipeThk: (+a[0] + +a[1]) / 2 }, "pipeThk"); }
          }} />
        
          <div style={{ marginTop: 8, fontSize: 11.5, fontWeight: 700 }}>Cast iron minimum by finished dia (then + {CI_PT_EXTRA} mm): tap one to use it</div>
          <Chips items={CI_MIN_THK.map((x) => `dia ${x.dia}: min ${x.min} → ${x.min + CI_PT_EXTRA} mm`)} hit={i.dia != null ? CI_MIN_THK.findIndex((x) => ciMinThk(i.dia as number) === x.min) : -1} onPick={(k) => { setPick(null); set({ pipeThk: CI_MIN_THK[k].min + CI_PT_EXTRA }, "pipeThk"); }} />
        </Pickable>
        {was("pipe")}
      </Sec>

      <Sec n="2a" costs={heads("Hub cost")} title="Hub/Gudgeons (Steel pipe)" cost={st ? r.hubCost : undefined} off={!st} offNote={ci ? "Not needed: a Cast iron pipe takes flanges, not hub/gudgeons." : "Pick the pipe metal above: Steel gives hub/gudgeons."} hint={`Hub weight: hub table, next size up of pipe OD${r.hubRow ? ` (${fmt(r.od ?? 0)} → ${r.hubRow.upTo}: ${r.hubRow.kg} kg)` : ""}
Cost = hub/gudgeons weight × rate (cast iron hub/gudgeons ${rateOf("Cast iron hub") ?? 90}, steel hub/gudgeons = the steel rate)`}>
        <Fields>
          <F l="Hub/Gudgeons weight (kg)" rule={`Hub table, next size up of pipe OD${r.hubRow ? ` (${fmt(r.od ?? 0)} → ${r.hubRow.upTo}: ${r.hubRow.kg} kg)` : ""}`}><Num value={i.hubWeightOv ?? null} amber={r.hubWeightSrc === "table"} bad={r.hubWeight == null} placeholder={r.hubWeight != null ? String(r.hubWeight) : "NA"} onChange={(v) => set({ hubWeightOv: v }, "hubWeightOv")} /></F>
          <F l="Hub/Gudgeons rate (Rs/kg)" rule={`Cast iron hub/gudgeons ${rateOf("Cast iron hub") ?? 90}, Steel hub/gudgeons = the Steel rate`}><Num value={i.hubRateOv ?? null} amber={i.hubRateOv == null && r.hubRate != null} bad={r.hubRate == null} placeholder={r.hubRate != null ? String(r.hubRate) : "NA"} onChange={(v) => set({ hubRateOv: v }, "hubRateOv")} /></F>
          <F l="Hub/Gudgeons cost (Rs)" rule={"Hub/Gudgeons weight × rate"}>{OvNum("hubCost", i.ov?.hubCost == null ? r.hubCost : null)}</F>
        </Fields>
        <Pickable title="Hub/Gudgeons weight table" using={r.hubRow ? `OD ${fmt(r.od ?? 0)} → ${r.hubRow.upTo}: ${r.hubRow.kg} kg` : "needs the pipe OD first"} note="The row in use is highlighted. To use another weight, type it in the Hub weight box.">
          <Chips items={T.hubWeight.map((x) => `${x.upTo}: ${x.kg} kg`)} hit={hIdx} />
        </Pickable>
        {was("hub")}
      </Sec>

      <Sec n="2b" costs={heads("Flange cost")} title={`Flange (${r.flangeMetal ?? "C.S"}, on a Cast iron pipe)`} cost={ci ? r.flangeCost : undefined} off={!ci} offNote={st ? "Not needed: a Steel pipe takes hub/gudgeons, not flanges." : "Pick the pipe metal above: Cast iron gives flanges."} hint={`Raw flange weight: flange table, size ${r.flangeSize ?? "?"} + bearing ${r.bearingSize ?? "?"}${r.bearingSizeSrc === "rule" ? " (standard bearing size)" : ""}${r.flangeWeight != null ? " = " + fmt(r.flangeWeight) + " kg" : ""}
Flange metal: ${r.flangeMetal === "Cast iron" ? `Cast iron, Rs ${rateOf("Cast iron")} per kg` : `C.S (cast steel), Rs ${FLANGE_CS_RATE} per kg`}. Cost = weight × rate`}>
        <Fields>
          <F l="Flange weight, raw (kg)" rule={`Flange table: size ${r.flangeSize ?? "?"} + bearing ${r.bearingSize ?? "?"}${r.bearingSizeSrc === "rule" ? " (standard bearing size)" : ""}${r.flangeWeight != null ? " = " + fmt(r.flangeWeight) + " kg" : ""}`}><Num value={i.flangeWeightOv ?? null} amber={r.flangeWeightSrc === "table"} bad={r.flangeWeight == null} placeholder={r.flangeWeight != null ? fmt(r.flangeWeight) : "NA"} onChange={(v) => set({ flangeWeightOv: v }, "flangeWeightOv")} /></F>
          <F l={`Flange rate (Rs/kg, ${r.flangeMetal ?? "C.S"})`} rule={r.flangeMetal === "Cast iron" ? `Cast iron: Rs ${rateOf("Cast iron")} per kg` : `C.S (cast steel): Rs ${FLANGE_CS_RATE} per kg`}><Num value={i.flangeRateOv ?? null} amber={i.flangeRateOv == null && r.flangeRate != null} bad={r.flangeRate == null} placeholder={r.flangeRate != null ? String(r.flangeRate) : "NA"} onChange={(v) => set({ flangeRateOv: v }, "flangeRateOv")} /></F>
          <F l="Flange cost (Rs)" rule={"Flange weight × flange rate"}>{OvNum("flangeCost", i.ov?.flangeCost == null ? r.flangeCost : null)}</F>
        </Fields>
        <Pickable title="Flange weight table" using={r.flangeSize ? `${r.flangeSize} dia · bearing ${r.bearingSize ?? "?"} · ${r.flangeWeight != null ? fmt(r.flangeWeight) : "NA"} kg` : "needs the pipe OD first"}
          note={`Pipe OD ${fmt(r.od ?? 0)} uses the ${r.flangeSize ?? "?"} dia rows${r.bearingSizeSrc === "rule" ? " (standard bearing size for this dia)" : ""}. Tap a row to use it; tap the selected row again to go back.`}>
          <div className="tw"><table className="tbl"><thead><tr><th>Dia</th><th>Bearing</th><th>Raw wt (kg)</th></tr></thead><tbody>
            {[...T.flangeWeight].sort((x, y) => x.size - y.size || x.bearing - y.bearing).map((x, k, arr) => {
              const first = k === 0 || arr[k - 1].size !== x.size;
              const sel = x.size === r.flangeSize && x.bearing === r.bearingSize;
              return (
                <tr key={`${x.size}-${x.bearing}`} data-pick className={sel ? "hit" : ""} style={!sel && x.size === r.flangeSize ? { background: "var(--hl)" } : undefined}
                  onClick={() => set(sel && (i.flangeSizeOv != null || i.bearingSizeOv != null) ? { flangeSizeOv: null, bearingSizeOv: null } : { flangeSizeOv: x.size, bearingSizeOv: x.bearing }, ["flangeSizeOv", "bearingSizeOv"])}>
                  <td>{first ? x.size : ""}</td><td>{x.bearing}</td><td>{x.raw != null ? fmt(x.raw) : "NA"}</td>
                </tr>
              );
            })}
          </tbody></table></div>
        </Pickable>
        {was("flange")}
      </Sec>

      <Sec n="4" title="Shaft" costs={heads("Shaft cost")} cost={r.shaftOn ? r.shaftCost : undefined} off={!r.shaftOn} offNote="Not needed: a Cast iron pipe takes flanges, so no shaft is costed. Only a Steel pipe with hub/gudgeons has a shaft."
        hint={`Weight = OD × OD × 3.14 × 7.8 × length / 4,000,000, then × the shaft metal rate\nShaft OD: from the drawing / enquiry, else last 2 digits of the bearing number × 6.5${r.shaftOd != null ? " = " + fmt(r.shaftOd) : ""}`}>
        <Fields>
          <F l="Shaft OD (mm)" rule={`From the drawing / enquiry, else last 2 digits of the bearing number × 6.5${r.shaftOd != null ? " = " + fmt(r.shaftOd) : ""}`}><Num value={i.shaftOd} bad={na("shaftOd")} amber={r.shaftOdSrc === "rule"} placeholder={r.shaftOdSrc === "rule" && r.shaftOd != null ? String(r.shaftOd) : ""} onChange={(v) => set({ shaftOd: v }, "shaftOd")} /></F>
          <F l="Shaft length (mm)" rule="Worked out from the drawing (see below). Type a length to replace it."><Num value={i.shaftLen} bad={na("shaftLen")} amber={r.shaftLenSrc === "rule"} placeholder={r.shaftLenSrc === "rule" && r.shaftLen != null ? String(r.shaftLen) : ""} onChange={(v) => set({ shaftLen: v }, "shaftLen")} /></F>
          <F l="Shaft weight (kg)" rule={"OD × OD × 3.14 × 7.8 × length / 4,000,000"}><Num value={i.shaftWeightOv ?? null} amber={r.shaftWeightSrc === "rule"} bad={r.shaftWeight == null} placeholder={r.shaftWeight != null ? fmt(r.shaftWeight) : "NA"} onChange={(v) => set({ shaftWeightOv: v }, "shaftWeightOv")} /></F>
          <F l="Metal rate (Rs/kg)" rule={"By the shaft OD: below 220 mm Rs 80, 220 mm and above Rs 95"}><Num value={i.shaftRateOv ?? null} amber={i.shaftRateOv == null && r.shaftRate != null} bad={r.shaftOn && r.shaftRate == null} placeholder={r.shaftRate != null ? String(r.shaftRate) : "NA"} onChange={(v) => set({ shaftRateOv: v }, "shaftRateOv")} /></F>
          <F l="Shaft cost (Rs)" rule={"Shaft weight × metal rate"}>{OvNum("shaftCost", i.ov?.shaftCost == null ? r.shaftCost : null)}</F>
        </Fields>
        <Pickable title="Shaft length, weight and cost: the working" link="see working" using={r.shaftLen != null ? `length ${fmt(r.shaftLen)} mm${r.shaftWeight != null ? ` · ${fmt(Math.round(r.shaftWeight * 100) / 100)} kg` : ""}` : "needs the journal steps from the drawing, or type the length"} note="Worked out from the drawing's journal steps. To use another length, type it in the Shaft length box.">
          <div className="tw"><table className="tbl"><thead><tr><th>Step</th><th>Working</th><th>Result</th></tr></thead><tbody>
            {(r.shaftRows ?? []).map((x, k) => <tr key={k} style={x[0] === "Shaft length" || x[0] === "Shaft cost" ? { fontWeight: 700 } : undefined}><td>{x[0]}</td><td>{x[1]}</td><td>{x[2]}</td></tr>)}
          </tbody></table></div>
        </Pickable>
        {was("shaft")}
      </Sec>

      <Sec n="5" title="Value addition" costs={heads("Value addition (Rs)")} cost={r.margin} hint={`Value addition = (pipe + ${st ? "hub/gudgeons" : "flange"}${r.shaftOn ? " + shaft" : ""}) × value addition % / 100${r.pipeCost != null && r.casting != null ? ` = (${fmt(Math.round(r.pipeCost))} + ${fmt(Math.round(r.casting))}${r.shaftOn ? " + " + fmt(Math.round(r.shaftCost ?? 0)) : ""}) × ${i.marginPct ?? "?"} / 100` : ""}`}>
        <Fields>
          <F l="Value addition %" rule={"40% unless changed"}><Num value={i.marginPct} onChange={(v) => set({ marginPct: v }, "marginPct")} /></F>
          <F l="Value addition (Rs)" rule={`(pipe + ${st ? "hub/gudgeons" : "flange"}${r.shaftOn ? " + shaft" : ""}) × value addition % / 100${r.pipeCost != null && r.casting != null ? ` = (${fmt(Math.round(r.pipeCost))} + ${fmt(Math.round(r.casting))}${r.shaftOn ? " + " + fmt(Math.round(r.shaftCost ?? 0)) : ""}) × ${i.marginPct ?? "?"} / 100` : ""}`}>{OvNum("margin", i.ov?.margin == null ? r.margin : null)}</F>
        </Fields>
        {was("margin")}
      </Sec>

      <Sec n="6" title="Coating" costs={heads("Coating cost")} cost={r.coatCost} hint={`Coating cost = finished dia × face length × coating rate / 100${i.dia != null && i.fl != null && r.coatRate != null ? ` = ${fmt(i.dia)} × ${fmt(i.fl)} × ${r.coatRate} / 100` : ""}`}>
        <Fields>
          <F l="Rate to use" rule={"Std unless Min"}><Sel value={i.rateUse} options={[["Std", "Std"], ["Min", "Min"]]} onChange={(v) => set({ rateUse: v as "Std" | "Min" })} /></F>
          <F l="Coating rate (Rs/sq cm)" rule={"Rate card, Std or Min, for the picked roller line; or typed"} tip="From the rate card (Std or Min). Type your own."><Num value={i.coatRate} bad={na("coatRate")} amber={r.coatRateSrc === "card"} placeholder={r.coatRateSrc === "card" && r.coatRate != null ? String(r.coatRate) : r.line ? "Ask Mohit" : "NA"} onChange={(v) => set({ coatRate: v }, "coatRate")} /></F>
          <F l="Coating cost (Rs)" rule={`Finished dia × face length × rate / 100${i.dia != null && i.fl != null && r.coatRate != null ? ` = ${fmt(i.dia)} × ${fmt(i.fl)} × ${r.coatRate} / 100` : ""}`}>{OvNum("coatCost", i.ov?.coatCost == null ? r.coatCost : null)}</F>
        </Fields>
        {was("coating")}
      </Sec>

      <Sec n="7" title="Machining" costs={heads("Machining")} cost={r.machCost} hint={`Machining table, next size up of finished dia${i.dia != null && r.machRow ? ` (${fmt(i.dia)} → ${r.machAbove ? `above the table, so the largest size is used: up to ${r.machRow.upTo}` : `up to ${r.machRow.upTo}`}: Rs ${fmt(r.machRow.cost)})` : ""}`}>
        <Fields>
          <F l="Finished dia (mm)"><Num value={i.dia} onChange={(v) => set({ dia: v }, "dia")} /></F>
          <F l="Machining cost (Rs)" rule={`Machining table, next size up of finished dia${r.machRow ? ` (${r.machAbove ? "above the table: largest size, " : ""}up to ${r.machRow.upTo}: Rs ${fmt(r.machRow.cost)})` : ""}`}>{OvNum("machCost", i.ov?.machCost == null ? r.machCost : null)}</F>
        </Fields>
        <Pickable title="Machining table" using={i.dia == null ? "needs the finished dia" : r.machRow ? `dia ${fmt(i.dia)} → ${r.machAbove ? "above the table: largest size " : ""}up to ${r.machRow.upTo}: Rs ${fmt(r.machRow.cost)}` : "above the table"} note="The row in use is highlighted. To use another amount, type it in the Machining cost box.">
          <Chips items={T.machining.map((x) => `up to ${x.upTo}: Rs ${fmt(x.cost)}`)} hit={mIdx} />
        </Pickable>
        {was("machining")}
      </Sec>

      <Sec n="8" title="Other charges" cost={(r.sleeveCost ?? 0) + (r.otherAmount ?? 0)}>
        <Fields>
          <F l="Sleeve cost (Rs)"><Num value={i.sleeveCost} onChange={(v) => set({ sleeveCost: v }, "sleeveCost")} /></F>
          <F l="Other charges: what"><Txt value={i.otherWhat} onChange={(v) => set({ otherWhat: v }, "otherWhat")} /></F>
          <F l="Other charges (Rs)" tip="Optional. Left blank, nothing is added to the total."><Num value={i.otherAmount} onChange={(v) => set({ otherAmount: v }, "otherAmount")} /></F>
        </Fields>
        {was("other")}
      </Sec>

      <Sec n="9" title="Total cost, one roller" costs={heads("Costing total, one roller")} cost={r.total}>
        <StackBar parts={r.parts} colors={COLORS} />
        {/* each part with what its figure stands on: the dimensions used, the weight and the metal rate */}
        <table className="tt tt-why">
          <thead><tr><th>Part and dimensions used</th><th>Weight</th><th>Metal rate</th><th>Rs</th></tr></thead>
          <tbody>
          {r.parts.map((p, k) => {
            const mm = (v: number | null | undefined) => (v == null ? "NA" : fmt(Math.round(v * 10) / 10));
            const w = p.key === "pipe" ? r.pipeWeight : p.key === "casting" ? (ci ? r.flangeWeight : r.hubWeight) : p.key === "shaft" ? r.shaftWeight : undefined;
            const rt = p.key === "pipe" ? r.pipeRate : p.key === "casting" ? (ci ? r.flangeRate : r.hubRate) : p.key === "shaft" ? r.shaftRate : undefined;
            const metal = p.key === "pipe" ? r.decided.pipe : p.key === "casting" ? (ci ? r.flangeMetal ?? "C.S" : i.hubMetal || (i.shrinkHub ? "Steel" : "Cast iron")) : p.key === "shaft" ? (r.decided.shaft || "by shaft OD") : "";
            const dims =
              p.key === "pipe" ? `OD ${mm(r.od)} × thickness ${mm(r.pt)} × length ${mm(r.pipeLen)} mm (ID ${mm(r.id)})`
              : p.key === "casting" ? (ci ? `Flange table size ${r.flangeSize ?? "NA"} · bearing ${r.bearingSize ?? "NA"} (pipe OD ${mm(r.od)})` : `Hub/Gudgeons table up to ${r.hubRow?.upTo ?? "NA"} (pipe OD ${mm(r.od)})`)
              : p.key === "shaft" ? `OD ${mm(r.shaftOd)} × length ${mm(r.shaftLen ?? i.shaftLen)} mm`
              : p.key === "margin" ? `${i.marginPct ?? "NA"}% on pipe + ${ci ? "flange" : "hub/gudgeons"}${r.shaftOn ? " + shaft" : ""}`
              : p.key === "coating" ? `Dia ${mm(i.dia)} × face length ${mm(i.fl)} mm × Rs ${r.coatRate ?? "NA"} / 100 · thickness ${mm(r.coatThk)} mm`
              : p.key === "machining" ? `Finished dia ${mm(i.dia)} mm${r.machRow ? ` · table up to ${r.machRow.upTo}` : ""}` : "";
            return (
              <tr key={p.key}>
                <td><i style={{ display: "inline-block", width: 9, height: 9, borderRadius: 2, marginRight: 6, background: COLORS[k] }} /><b>{p.label}</b><span className="dm">{dims}</span></td>
                <td>{w === undefined ? "" : w == null ? "NA" : `${fmt(Math.round(w))} kg`}</td>
                <td>{rt === undefined ? "" : <>{rt == null ? "NA" : `Rs ${fmt(rt)}/kg`}<span className="dm">{metal}</span></>}</td>
                <td className={p.value == null ? "miss" : ""}><b>{p.value == null ? "NA" : fmt(Math.round(p.value))}</b></td>
              </tr>
            );
          })}
          {r.sleeveCost ? <tr><td><b>Sleeve</b></td><td /><td /><td><b>{fmt(r.sleeveCost)}</b></td></tr> : null}
          {r.otherAmount ? <tr><td><b>Other</b><span className="dm">{i.otherWhat}</span></td><td /><td /><td><b>{fmt(r.otherAmount)}</b></td></tr> : null}
          <tr className="gt"><td>Total</td><td /><td /><td className={r.total == null ? "miss" : ""}><b>{r.total == null ? "NA" : "Rs " + fmt(Math.round(r.total))}</b></td></tr>
        </tbody></table>
        <FinalPrice costing={r.total} value={i.finalPrice ?? null} reason={i.finalReason ?? ""} onValue={(v) => set({ finalPrice: v }, "finalPrice")} onReason={(v) => set({ finalReason: v }, "finalReason")} adjMode={i.finalAdjMode ?? "set"} adjValue={i.finalAdjValue ?? null} onAdj={(m, v) => set({ finalAdjMode: m, finalAdjValue: v }, "finalAdj")} />
        {was("total")}
        <ReviseLink enquiryId={bar.enquiryId} rollId={bar.rollId} />
      </Sec>

      <Dock total={total} totalNote={totalNote} approved={approved} canApprove={bar.canApprove} canOk={total != null} onApprove={() => c.approve()} enquiryId={bar.enquiryId} />
    </div>
  );
}
