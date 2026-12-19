"use client";
import { useCallback } from "react";
import { costJobWork } from "@/lib/costDash/jobWork";
import { fmt } from "@/lib/costDash/format";
import { JOB_OPTIONS, type JobOption, type JobWorkInput, type Tables } from "@/lib/costDash/types";
import { COLORS, Combo, Num, Ro, Sel, StackBar, Txt } from "./parts";
import { CleanHead, Dock, F, Fields, Pickable, Sec } from "./clean";
import FinalPrice from "./FinalPrice";
import { againstOriginal, headCosts, headTotals, useVersions, ReviseLink, Was } from "./CostingCompare";
import type { Section } from "@/lib/costDash/versions";
import NewRollerForm from "./NewRollerForm";
import { CostBar, useCosting, useDark, type BarProps } from "./useCosting";

const BLANK = {
  line: null, qty: null, dia: null, fl: null, cambering: "", option: null, coatRate: null, coatUse: "Std", grindKey: null, grindRate: null, grindUse: "Std",
  repairKey: null, repairRate: null, repairUse: "Std", sides: null, otherRepair: null,
} as const;

/** The clean job work sheet: same sections, numbers and boxes as the detailed one, laid out for reading and for a phone. Everything can still be changed here. */
export default function JobWorkClean({ tables: T, initial, initialTyped, bar, picked }: { tables: Tables; initial: JobWorkInput; initialTyped: string[]; bar: BarProps; picked: string }) {
  const compute = useCallback((i: JobWorkInput) => costJobWork(i, T), [T]);
  const blank = { ...BLANK, text: "", client: initial.client, contact: initial.contact, enquiryNo: initial.enquiryNo, salesManager: initial.salesManager, drawingNo: initial.drawingNo } as unknown as JobWorkInput;
  const c = useCosting<JobWorkInput, ReturnType<typeof costJobWork>>({ initial, blank, initialTyped, compute, props: bar });
  const { inputs: i, result: r, set } = c;
  const [dark, toggleDark] = useDark();
  const na = (k: string) => r.na.includes(k);
  const OvNum = (k: string, auto: number | null, bad?: boolean) => (
    <Num value={i.ov?.[k] ?? null} amber={i.ov?.[k] == null && auto != null} bad={i.ov?.[k] == null && auto == null && bad !== false} placeholder={auto != null ? fmt(auto) : "NA"}
      onChange={(v) => set({ ov: { ...(i.ov ?? {}), [k]: v } }, "ov." + k)} />
  );
  const f = r.flags, none = i.option == null;
  const L = r.line;
  const rcLines = L ? T.rateCard.map((x, k) => [x, k] as const).filter(([x]) => x.roller === L.roller) : [];
  const phi = (v: number | null, src: string | null, label: string) => (src === "typed" ? "" : v != null ? String(v) : label);
  const off = (k: 0 | 1 | 2) => !none && !f[k];
  const total = i.finalPrice ?? r.total;
  const kept = useVersions(bar.enquiryId, bar.rollId, false, c.saved + c.status);
  const baseNote = i.finalPrice != null ? (r.total != null ? `As per costing: Rs ${fmt(Math.round(r.total))}` : undefined) : i.qty != null && i.qty > 0 && r.totalQty != null ? `For ${i.qty} roller${i.qty > 1 ? "s" : ""}: Rs ${fmt(Math.round(r.totalQty))}` : undefined;
  const totalNote = [baseNote, againstOriginal(kept.original, r.total)].filter(Boolean).join(" · ") || undefined;
  const approved = c.status === "approved";
  const was = (sec: Section) => <Was kind="job_work" sec={sec} inputs={i} result={r} state={kept} />;   // what changed, inside its own section
  const heads = (label: string) => headCosts("job_work", i, r, kept, label);   // one total per costing in the section headings
  const grindRow = T.grindingRates.find((g) => g.key === r.grindKey), repRow = T.repairRates.find((g) => g.key === r.repairKey);

  return (
    <div className={`cd clean${dark ? " dark" : ""}`}>
      <datalist id="cd-contacts">{(bar.contactOptions ?? []).map((o) => <option key={o} value={o} />)}</datalist>
      <CostBar p={bar} status={c.status} saved={c.saved} savedAt={c.savedAt} onSave={c.saveNow} err={c.err} total={total} onApprove={c.approve} onUnapprove={c.unapprove} onClear={c.clear} dark={dark} onDark={toggleDark} />
      <CleanHead totals={headTotals("job_work", i, r, kept)} company={i.client} clientKind={bar.clientKind} work={i.option != null ? `Job work · ${JOB_OPTIONS[i.option][0]}` : "Job work"} total={total} totalNote={totalNote} approvedBy={approved ? bar.approvedBy ?? "MD" : null} approvedAt={bar.approvedAtTxt}
        contact={i.contact} onContact={(v) => set({ contact: v }, "contact")} date={i.enquiryNo} manager={i.salesManager} drawings={bar.drawings ?? []} enquiryId={bar.enquiryId} edit={bar.enqEdit}
        otherLines={bar.rolls.filter((x) => x.id !== bar.rollId).map((x) => x.label.replace(/^Roller line /, "Line "))}>
        <Fields>
        <F l="Roller name / type"><Combo lines={T.rateCard} line={i.line} field="roller" onPick={(x) => set({ line: x }, "line")} /></F>
        <F l="Finished dia (mm)"><Num value={i.dia} bad={na("dia")} onChange={(v) => set({ dia: v }, "dia")} /></F>
        <F l="Face length (mm)"><Num value={i.fl} bad={na("fl")} onChange={(v) => set({ fl: v }, "fl")} /></F>
        <F l="Coating name"><Combo lines={T.rateCard} line={i.line} field="coating" onPick={(x) => set({ line: x }, "line")} /></F>
        <F l="Coating thickness" tip="From the enquiry or the rate card. Type your own, or pick a rate card line with the arrow."><Combo lines={T.rateCard} line={i.line} field="thickness" typed={i.coatThk ?? null} onPick={(x) => set({ line: x }, "line")} onType={(v) => set({ coatThk: v }, "coatThk")} /></F>
        <F l="Coating hardness"><Combo lines={T.rateCard} line={i.line} field="hardness" onPick={(x) => set({ line: x }, "line")} /></F>
        <F l="Quantity"><Num value={i.qty} onChange={(v) => set({ qty: v }, "qty")} /></F>
        <F l="Cambering" tip="Ask the client for re-coating and grinding. It does not change the price."><Txt value={i.cambering} bad={na("cambering")} onChange={(v) => set({ cambering: v }, "cambering")} /></F>
        </Fields>
        <NewRollerForm lines={T.rateCard} canEdit={bar.canApprove} onAdded={(x) => set({ line: x }, "line")} />
      </CleanHead>
      {picked ? <div className="note" style={{ paddingLeft: 0 }}>Picked automatically: {picked}</div> : null}
      {was("main")}


      <Sec showHint title="Job work type" hint="Picked from the enquiry. Tap one to change it; tap it again to clear.">
        <div className="jwg">
          {JOB_OPTIONS.map((o, k) => (
            <button key={k} type="button" className={`jwb${i.option === k ? " act" : ""}`} onClick={() => set({ option: i.option === k ? null : (k as JobOption) }, "option")}>{k + 1}. {o[0]}</button>
          ))}
        </div>
      </Sec>

      <Sec n="1" title="Re-coating" costs={heads("Re-coating cost")} cost={off(0) ? undefined : r.coatCost} off={off(0)} hint="Finished dia × face length × coating rate / 100">
        <Fields>
          <F l="Rate to use"><Sel value={i.coatUse} options={[["Std", "Std"], ["Min", "Min"]]} onChange={(v) => set({ coatUse: v as "Std" | "Min" })} /></F>
          <F l="Coating rate (Rs/sq cm)" rule={"Rate card, Std or Min, for the picked roller line; or typed"} tip="From the rate card (Std or Min). Type your own."><Num value={i.coatRate} bad={f[0] && r.coatRate == null} amber={r.coatRateSrc === "card"} placeholder={phi(r.coatRate, r.coatRateSrc, L ? "Ask Mohit" : "NA")} onChange={(v) => set({ coatRate: v }, "coatRate")} /></F>
          <F l="Coating cost (Rs)" rule={`Finished dia × face length × rate / 100${i.dia != null && i.fl != null && r.coatRate != null ? ` = ${fmt(i.dia)} × ${fmt(i.fl)} × ${r.coatRate} / 100` : ""}`}>{OvNum("coatCost", i.ov?.coatCost == null ? r.coatCost : null, f[0])}</F>
        </Fields>
        <Pickable title="Rate card for this roller" using={L ? `${L.coating} · ${L.thickness ? L.thickness + " mm" : "thickness: ask"} · Min ${L.min ?? "Ask"} / Std ${L.std ?? "Ask"}` : "pick the roller first"} note="Tap a line to use it.">
          {L ? <table className="tbl"><thead><tr><th>Coating</th><th>Thick</th><th>Min</th><th>Std</th></tr></thead><tbody>
            {rcLines.map(([x, k]) => <tr key={k} data-pick="1" className={k === i.line ? "hit" : ""} onClick={() => set({ line: k }, "line")}><td>{x.coating}</td><td>{x.thickness ? x.thickness + " mm" : "Ask"}</td><td>{x.min ?? "Ask"}</td><td>{x.std ?? "Ask"}</td></tr>)}
          </tbody></table> : <div className="e">Pick the roller line first</div>}
        </Pickable>
        {was("coating")}
      </Sec>

      <Sec n="2" title="Grinding" costs={heads("Grinding cost")} cost={off(1) ? undefined : r.grindCost} off={off(1)} hint="Finished dia × face length × grinding rate / 100">
        <Fields>
          <F l="Grinding type" rule={"Named roller, else by finished dia; a hand pick sticks"} tip="Named roller, else by finished dia. A hand pick sticks."><Sel value={r.grindKey ?? ""} bad={f[1] && !r.grind} options={[["", "Pick"], ...T.grindingRates.map((g) => [g.key, g.type] as [string, string])]} onChange={(v) => set({ grindKey: (v || null) as JobWorkInput["grindKey"] }, "grindKey")} /></F>
          <F l="Rate to use"><Sel value={i.grindUse} options={[["Std", "Std"], ["Min", "Min"]]} onChange={(v) => set({ grindUse: v as "Std" | "Min" })} /></F>
          <F l="Grinding rate (Rs/sq cm)" rule={"Grinding table, Std or Min; or typed"}><Num value={i.grindRate} bad={f[1] && r.grindRate == null} amber={r.grindRateSrc === "table"} placeholder={phi(r.grindRate, r.grindRateSrc, "NA")} onChange={(v) => set({ grindRate: v }, "grindRate")} /></F>
          <F l="Grinding cost (Rs)" rule={`Finished dia × face length × rate / 100${i.dia != null && i.fl != null && r.grindRate != null ? ` = ${fmt(i.dia)} × ${fmt(i.fl)} × ${r.grindRate} / 100` : ""}`}>{OvNum("grindCost", i.ov?.grindCost == null ? r.grindCost : null, f[1])}</F>
        </Fields>
        <Pickable title="Grinding table" using={grindRow ? `${grindRow.type} · Min ${grindRow.min} / Std ${grindRow.std}` : "no row picked yet"} note="Tap a row to use it.">
          <table className="tbl"><thead><tr><th>Type</th><th>Min</th><th>Std</th></tr></thead><tbody>
            {T.grindingRates.map((g) => <tr key={g.key} data-pick="1" className={g.key === r.grindKey ? "hit" : ""} onClick={() => set({ grindKey: g.key }, "grindKey")}><td>{g.type}</td><td>{g.min}</td><td>{g.std}</td></tr>)}
          </tbody></table>
        </Pickable>
        {was("grinding")}
      </Sec>

      <Sec n="3" title="Repair" costs={heads("Repair cost")} cost={off(2) ? undefined : r.repairCost} off={off(2)} hint="Sides × rate each side + other repair charges. As per drawing.">
        <Fields>
          <F l="Repair type" rule={"As per drawing"}><Sel value={r.repairKey ?? ""} bad={f[2] && !r.repair} options={[["", "Pick"], ...T.repairRates.map((g) => [g.key, g.type] as [string, string])]} onChange={(v) => set({ repairKey: (v || null) as JobWorkInput["repairKey"] }, "repairKey")} /></F>
          <F l="Sides" rule={"From the enquiry / drawing: never assumed"} tip="From the enquiry / drawing. Never assumed."><Num value={i.sides} bad={f[2] && i.sides == null} onChange={(v) => set({ sides: v }, "sides")} /></F>
          <F l="Rate to use"><Sel value={i.repairUse} options={[["Std", "Std"], ["Min", "Min"]]} onChange={(v) => set({ repairUse: v as "Std" | "Min" })} /></F>
          <F l="Rate each side (Rs)" rule={"Repair table by type, Std or Min; or typed"}><Num value={i.repairRate} bad={f[2] && r.repairRate == null} amber={r.repairRateSrc === "table"} placeholder={phi(r.repairRate, r.repairRateSrc, "NA")} onChange={(v) => set({ repairRate: v }, "repairRate")} /></F>
          <F l="Other repair charges (Rs)"><Num value={i.otherRepair} onChange={(v) => set({ otherRepair: v }, "otherRepair")} /></F>
          <F l="Repair cost (Rs)" rule={"Sides × rate each side + other repair charges"}>{OvNum("repairCost", i.ov?.repairCost == null ? r.repairCost : null, f[2])}</F>
        </Fields>
        <Pickable title="Repair table" using={repRow ? `${repRow.type} · Min ${fmt(repRow.min)} / Std ${fmt(repRow.std)}` : "no row picked yet"} note="Tap a row to use it.">
          <table className="tbl"><thead><tr><th>Type</th><th>Min</th><th>Std</th></tr></thead><tbody>
            {T.repairRates.map((g) => <tr key={g.key} data-pick="1" className={g.key === r.repairKey ? "hit" : ""} onClick={() => set({ repairKey: g.key }, "repairKey")}><td>{g.type}</td><td>{fmt(g.min)}</td><td>{fmt(g.std)}</td></tr>)}
          </tbody></table>
        </Pickable>
        {was("repair")}
      </Sec>

      <Sec n="4" title="Total cost" costs={heads("Costing total, one roller")} cost={r.total}>
        <div className="hint">{r.total == null ? (r.parts.length ? "NA because the red items are missing." : "Pick the job work type first.") : r.parts.map((p) => p.label).join(" + ")}{r.total != null ? (i.qty != null && i.qty > 0 ? `  ·  For ${i.qty} roller${i.qty > 1 ? "s" : ""}: Rs ${fmt(Math.round(r.totalQty ?? 0))}` : "  ·  Quantity not given: total shown is for one roller") : ""}</div>
        <StackBar parts={r.parts} colors={r.parts.map((p) => COLORS[p.key === "recoating" ? 0 : p.key === "grinding" ? 1 : 2])} />
        <table className="tt"><tbody>
          {r.parts.map((p) => (
            <tr key={p.key}><td><i style={{ display: "inline-block", width: 9, height: 9, borderRadius: 2, marginRight: 6, background: COLORS[p.key === "recoating" ? 0 : p.key === "grinding" ? 1 : 2] }} />{p.label}</td>
              <td className={p.value == null ? "miss" : ""}><b>{p.value == null ? "NA" : fmt(Math.round(p.value))}</b></td></tr>
          ))}
          <tr className="gt"><td>Total</td><td className={r.total == null ? "miss" : ""}><b>{r.total == null ? "NA" : "Rs " + fmt(Math.round(r.total))}</b></td></tr>
        </tbody></table>
        <FinalPrice costing={r.total} value={i.finalPrice ?? null} reason={i.finalReason ?? ""} onValue={(v) => set({ finalPrice: v }, "finalPrice")} onReason={(v) => set({ finalReason: v }, "finalReason")} adjMode={i.finalAdjMode ?? "set"} adjValue={i.finalAdjValue ?? null} onAdj={(m, v) => set({ finalAdjMode: m, finalAdjValue: v }, "finalAdj")} />
        {was("total")}
        <ReviseLink enquiryId={bar.enquiryId} rollId={bar.rollId} />
      </Sec>
      <Dock total={total} totalNote={totalNote} approved={approved} canApprove={bar.canApprove} canOk={total != null} onApprove={() => c.approve()} enquiryId={bar.enquiryId} />
    </div>
  );
}
