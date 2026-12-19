"use client";
import { useCallback } from "react";
import { CompanyField, DateField, ManagerField } from "./EnqEdit";
import { costJobWork } from "@/lib/costDash/jobWork";
import { fmt } from "@/lib/costDash/format";
import { JOB_OPTIONS, type JobOption, type JobWorkInput, type Tables } from "@/lib/costDash/types";
import { Card, COLORS, Combo, Num, Out, R, Ro, Rows, Sel, Shut, StackBar, TableBox, Txt } from "./parts";
import CostSummary from "./CostSummary";
import FinalPrice from "./FinalPrice";
import { CostBar, useCosting, useDark, type BarProps } from "./useCosting";

const BLANK = {
  line: null, qty: null, dia: null, fl: null, cambering: "", option: null, coatRate: null, coatUse: "Std", grindKey: null, grindRate: null, grindUse: "Std",
  repairKey: null, repairRate: null, repairUse: "Std", sides: null, otherRepair: null,
} as const;

export default function JobWorkDashboard({ tables: T, initial, initialTyped, bar, picked }: { tables: Tables; initial: JobWorkInput; initialTyped: string[]; bar: BarProps; picked: string }) {
  const compute = useCallback((i: JobWorkInput) => costJobWork(i, T), [T]);
  const blank = { ...BLANK, text: "", client: initial.client, contact: initial.contact, enquiryNo: initial.enquiryNo, salesManager: initial.salesManager, drawingNo: initial.drawingNo } as unknown as JobWorkInput;
  const c = useCosting<JobWorkInput, ReturnType<typeof costJobWork>>({ initial, blank, initialTyped, compute, props: bar });
  const { inputs: i, result: r, set } = c;
  const [dark, toggleDark] = useDark();
  const na = (k: string) => r.na.includes(k);
  /** A calculated cost: shows the automatic value until you type; a typed value wins and clearing it returns to automatic. */
  const OvNum = (k: string, auto: number | null, bad?: boolean) => (
    <Num value={i.ov?.[k] ?? null} amber={i.ov?.[k] == null && auto != null} bad={i.ov?.[k] == null && auto == null && bad !== false} placeholder={auto != null ? fmt(auto) : "NA"}
      onChange={(v) => set({ ov: { ...(i.ov ?? {}), [k]: v } }, "ov." + k)} />
  );
  const f = r.flags, none = i.option == null;
  const L = r.line;
  const rcLines = L ? T.rateCard.map((x, k) => [x, k] as const).filter(([x]) => x.roller === L.roller) : [];
  const phi = (v: number | null, src: string | null, label: string) => (src === "typed" ? "" : v != null ? String(v) : label);
  const off = (k: 0 | 1 | 2) => (!none && !f[k] ? " off" : "");

  return (
    <div className={`cd${dark ? " dark" : ""}`}>
      <datalist id="cd-contacts">{(bar.contactOptions ?? []).map((o) => <option key={o} value={o} />)}</datalist>
      <CostSummary company={i.client} clientKind={bar.clientKind} contact={i.contact} manager={i.salesManager} work={i.option != null ? `Job work · ${JOB_OPTIONS[i.option][0]}` : "Job work (type not picked)"} roller={[r.line?.roller, r.line?.coating ? `(${r.line.coating})` : "", i.dia != null && i.fl != null ? `${fmt(i.dia)} x ${fmt(i.fl)} mm` : "", i.qty != null ? `Qty ${i.qty}` : ""].filter(Boolean).join(" · ")}
        otherLines={bar.rolls.filter((x) => x.id !== bar.rollId).map((x) => x.label.replace(/^Roller line /, "Line "))} date={i.enquiryNo} total={i.finalPrice ?? r.total} totalNote={i.finalPrice != null ? (r.total != null ? `As per costing: Rs ${fmt(Math.round(r.total))}` : undefined) : i.qty != null && i.qty > 0 && r.totalQty != null ? `For ${i.qty} roller${i.qty > 1 ? "s" : ""}: Rs ${fmt(Math.round(r.totalQty))}` : undefined} approvedBy={c.status === "approved" ? bar.approvedBy ?? "MD" : null} approvedAt={bar.approvedAtTxt} />
      <div className="top"><div><h1>Job work costing</h1><div style={{ color: "var(--mut)" }}>Re-coating, grinding and repair. Everything comes from the saved enquiry; type only what is red or what you want to change. Red = missing (NA), amber = from the rate card or a table.</div></div></div>
      <CostBar p={bar} status={c.status} saved={c.saved} savedAt={c.savedAt} onSave={c.saveNow} err={c.err} total={i.finalPrice ?? r.total} onApprove={c.approve} onUnapprove={c.unapprove} onClear={c.clear} dark={dark} onDark={toggleDark} />
      {picked ? <div className="note" style={{ paddingLeft: 0 }}>Picked automatically: {picked}</div> : null}

      <div className="grid">
        <Card title="Client and enquiry"><Rows>
          <R l="Client" tip="Type to change: companies already in the app show up">{bar.enqEdit ? <CompanyField enquiryId={bar.enquiryId} name={i.client} /> : <Ro v={i.client} />}</R>
          <R l="Contact / city" tip="FROM ENQUIRY; type here if it is missing or wrong"><Txt list="cd-contacts" value={i.contact} bad={!i.contact.trim()} placeholder="pick or type contact / city" onChange={(v) => set({ contact: v }, "contact")} /></R>
          <R l="Enquiry date" tip="Saved on the enquiry">{bar.enqEdit ? <DateField enquiryId={bar.enquiryId} edit={bar.enqEdit} /> : <Ro v={i.enquiryNo} />}</R>
          <R l="Sales manager" tip="Saved on the enquiry: Ashoka's own person, never a client contact">{bar.enqEdit ? <ManagerField enquiryId={bar.enquiryId} edit={bar.enqEdit} /> : <Ro v={i.salesManager} />}</R>
          <R l="Drawing no." tip="FROM ENQUIRY; type here if it is missing"><Txt value={i.drawingNo} bad={!i.drawingNo.trim()} placeholder="type drawing no." onChange={(v) => set({ drawingNo: v }, "drawingNo")} /></R>
        </Rows></Card>

        <Card title="Roller details"><Rows>
          <R l="Roller name" tip="FROM ENQUIRY: rate card line"><Combo lines={T.rateCard} line={i.line} field="roller" onPick={(x) => set({ line: x }, "line")} /></R>
          <R l="Coating name" tip="FROM RATE CARD"><Combo lines={T.rateCard} line={i.line} field="coating" onPick={(x) => set({ line: x }, "line")} /></R>
          <R l="Coating thickness" tip="FROM RATE CARD"><Combo lines={T.rateCard} line={i.line} field="thickness" onPick={(x) => set({ line: x }, "line")} /></R>
          <R l="Coating hardness" tip="FROM RATE CARD"><Combo lines={T.rateCard} line={i.line} field="hardness" onPick={(x) => set({ line: x }, "line")} /></R>
          <R l="Quantity" tip="FROM ENQUIRY"><Num value={i.qty} onChange={(v) => set({ qty: v }, "qty")} /></R>
          <R l="Finished dia (mm)" tip="FROM ENQUIRY"><Num value={i.dia} bad={na("dia")} onChange={(v) => set({ dia: v }, "dia")} /></R>
          <R l="Face length (mm)" tip="FROM ENQUIRY"><Num value={i.fl} bad={na("fl")} onChange={(v) => set({ fl: v }, "fl")} /></R>
          <R l="Cambering" tip="Ask the client for re-coating and grinding. It does not change the price."><Txt value={i.cambering} bad={na("cambering")} onChange={(v) => set({ cambering: v }, "cambering")} /></R>
        </Rows></Card>

        <Card title="Job work type" sub="picked from the enquiry">
          <div style={{ padding: "4px 6px" }}>
            {JOB_OPTIONS.map((o, k) => (
              <button key={k} type="button" className={`jwb${i.option === k ? " act" : ""}`} onClick={() => set({ option: i.option === k ? null : (k as JobOption) }, "option")}>{k + 1}. {o[0]}</button>
            ))}
          </div>
        </Card>
      </div>

      <div className="grid">
        <Card title="1. Re-coating" className={off(0).trim()}><Rows>
          <TableBox title="Rate card: lines for this roller">
            {L ? <table className="tbl"><thead><tr><th>Coating</th><th>Thick</th><th>Min</th><th>Std</th></tr></thead><tbody>
              {rcLines.map(([x, k]) => <tr key={k} data-pick="1" className={k === i.line ? "hit" : ""} onClick={() => set({ line: k }, "line")}><td>{x.coating}</td><td>{x.thickness ? x.thickness + " mm" : "Ask"}</td><td>{x.min ?? "Ask"}</td><td>{x.std ?? "Ask"}</td></tr>)}
            </tbody></table> : <div className="e">Pick the roller line first</div>}
          </TableBox>
          <R l="Finished dia (mm)" tip="From roller details (the same box)"><Num value={i.dia} bad={(f[0] || f[1]) && i.dia == null} onChange={(v) => set({ dia: v }, "dia")} /></R>
          <R l="Face length (mm)" tip="From roller details (the same box)"><Num value={i.fl} bad={(f[0] || f[1]) && i.fl == null} onChange={(v) => set({ fl: v }, "fl")} /></R>
          <R l="Coating" tip="From the roller line"><Out v={L ? L.coating : null} bad={!L} /></R>
          <R l="Rate to use" tip="Std unless Min"><Sel value={i.coatUse} options={[["Std", "Std"], ["Min", "Min"]]} onChange={(v) => set({ coatUse: v as "Std" | "Min" })} /></R>
          <R l="Coating rate (Rs/sq cm)" tip="Fills from the rate card (Std or Min). Type your own to override.">
            <Num value={i.coatRate} bad={f[0] && r.coatRate == null} amber={r.coatRateSrc === "card"} placeholder={phi(r.coatRate, r.coatRateSrc, L ? "Ask Mohit" : "NA")} onChange={(v) => set({ coatRate: v }, "coatRate")} />
          </R>
          <R l="COATING COST" tip="Dia x face length x rate / 100" cls="cost">{OvNum("coatCost", i.ov?.coatCost == null ? r.coatCost : null, f[0])}</R>
        </Rows></Card>

        <Card title="2. Grinding" className={off(1).trim()}><Rows>
          <TableBox title="Grinding table: which row was picked">
            <table className="tbl"><thead><tr><th>Type</th><th>Min</th><th>Std</th></tr></thead><tbody>
              {T.grindingRates.map((g) => <tr key={g.key} data-pick="1" className={g.key === r.grindKey ? "hit" : ""} onClick={() => set({ grindKey: g.key }, "grindKey")}><td>{g.type}</td><td>{g.min}</td><td>{g.std}</td></tr>)}
            </tbody></table>
          </TableBox>
          <R l="Grinding type" tip="Named roller, else by finished dia. A hand pick sticks."><Sel value={r.grindKey ?? ""} bad={f[1] && !r.grind} options={[["", "Pick"], ...T.grindingRates.map((g) => [g.key, g.type] as [string, string])]} onChange={(v) => set({ grindKey: (v || null) as JobWorkInput["grindKey"] }, "grindKey")} /></R>
          <R l="Finished dia (mm)" tip="From roller details (the same box)"><Num value={i.dia} bad={(f[0] || f[1]) && i.dia == null} onChange={(v) => set({ dia: v }, "dia")} /></R>
          <R l="Face length (mm)" tip="From roller details (the same box)"><Num value={i.fl} bad={(f[0] || f[1]) && i.fl == null} onChange={(v) => set({ fl: v }, "fl")} /></R>
          <R l="Rate to use" tip="Std unless Min"><Sel value={i.grindUse} options={[["Std", "Std"], ["Min", "Min"]]} onChange={(v) => set({ grindUse: v as "Std" | "Min" })} /></R>
          <R l="Grinding rate (Rs/sq cm)" tip="Fills from the grinding table. Type your own to override.">
            <Num value={i.grindRate} bad={f[1] && r.grindRate == null} amber={r.grindRateSrc === "table"} placeholder={phi(r.grindRate, r.grindRateSrc, "NA")} onChange={(v) => set({ grindRate: v }, "grindRate")} />
          </R>
          <R l="GRINDING COST" tip="Dia x face length x rate / 100" cls="cost">{OvNum("grindCost", i.ov?.grindCost == null ? r.grindCost : null, f[1])}</R>
        </Rows></Card>

        <Card title="3. Repair" className={off(2).trim()}><Rows>
          <TableBox title="Repair table: which row was picked">
            <table className="tbl"><thead><tr><th>Type</th><th>Min</th><th>Std</th></tr></thead><tbody>
              {T.repairRates.map((g) => <tr key={g.key} data-pick="1" className={g.key === r.repairKey ? "hit" : ""} onClick={() => set({ repairKey: g.key }, "repairKey")}><td>{g.type}</td><td>{fmt(g.min)}</td><td>{fmt(g.std)}</td></tr>)}
            </tbody></table>
          </TableBox>
          <R l="Repair type" tip="As per drawing"><Sel value={r.repairKey ?? ""} bad={f[2] && !r.repair} options={[["", "Pick"], ...T.repairRates.map((g) => [g.key, g.type] as [string, string])]} onChange={(v) => set({ repairKey: (v || null) as JobWorkInput["repairKey"] }, "repairKey")} /></R>
          <R l="Sides" tip="FROM ENQUIRY / DRAWING. Never assumed."><Num value={i.sides} bad={f[2] && i.sides == null} onChange={(v) => set({ sides: v }, "sides")} /></R>
          <R l="Rate to use" tip="Std unless Min"><Sel value={i.repairUse} options={[["Std", "Std"], ["Min", "Min"]]} onChange={(v) => set({ repairUse: v as "Std" | "Min" })} /></R>
          <R l="Rate each side (Rs)" tip="Fills from the repair table. Type your own to override.">
            <Num value={i.repairRate} bad={f[2] && r.repairRate == null} amber={r.repairRateSrc === "table"} placeholder={phi(r.repairRate, r.repairRateSrc, "NA")} onChange={(v) => set({ repairRate: v }, "repairRate")} />
          </R>
          <R l="Other repair charges (Rs)" tip="TYPED"><Num value={i.otherRepair} onChange={(v) => set({ otherRepair: v }, "otherRepair")} /></R>
          <R l="REPAIR COST" tip="Sides x rate each side + other repair charges" cls="cost">{OvNum("repairCost", i.ov?.repairCost == null ? r.repairCost : null, f[2])}</R>
        </Rows></Card>
      </div>

      <div className="grid">
        <Card title="4. Total cost" sub="job work" className="two">
          <div style={{ padding: "6px 8px" }}>
            <div className="tot" style={{ color: r.total == null ? "var(--red)" : "var(--fg)" }}>{r.total == null ? "NA" : "Rs " + fmt(Math.round(r.total))}</div>
            <div style={{ fontSize: 12, fontWeight: 700, marginTop: 2 }}>{r.total == null ? "" : i.qty != null && i.qty > 0 ? `For ${i.qty} roller${i.qty > 1 ? "s" : ""}: Rs ${fmt(Math.round(r.totalQty ?? 0))}` : "Quantity not given: total shown is for one roller"}</div>
            <div style={{ color: "var(--mut)", fontSize: 11 }}>{r.total == null ? (r.parts.length ? "NA because the red items are missing." : "Pick the job work type first.") : r.parts.map((p) => p.label).join(" + ")}</div>
            <StackBar parts={r.parts} colors={r.parts.map((p) => COLORS[p.key === "recoating" ? 0 : p.key === "grinding" ? 1 : 2])} />
            <table><tbody>
              {r.parts.map((p) => (
                <tr key={p.key}><td style={{ width: 14 }}><span style={{ display: "inline-block", width: 8, height: 8, borderRadius: 2, background: COLORS[p.key === "recoating" ? 0 : p.key === "grinding" ? 1 : 2] }} /></td><td>{p.label}</td>
                  <td style={{ textAlign: "right" }}><div className={`o${p.value == null ? " miss" : ""}`} style={{ textAlign: "right" }}>{p.value == null ? "NA" : fmt(Math.round(p.value))}</div></td></tr>
              ))}
            </tbody></table>
            <FinalPrice costing={r.total} value={i.finalPrice ?? null} reason={i.finalReason ?? ""} onValue={(v) => set({ finalPrice: v }, "finalPrice")} onReason={(v) => set({ finalReason: v }, "finalReason")} adjMode={i.finalAdjMode ?? "set"} adjValue={i.finalAdjValue ?? null} onAdj={(m, v) => set({ finalAdjMode: m, finalAdjValue: v }, "finalAdj")} />
          </div>
        </Card>
        <Card title="Rules for job work"><ul style={{ fontSize: 11, padding: "6px 8px 6px 22px" }}>
          <li>Re-coating and grinding: finished dia and face length are what the offer needs</li>
          <li>Repair: as per drawing</li>
          <li>Re-coating and grinding: ask the client for the cambering requirement</li>
          <li>Re-rubberizing and re-covering are re-coating</li>
          <li>Rate to use: Std unless Min; any rate can be typed over</li>
        </ul></Card>
      </div>

      <details className="dep">
        <summary>Dependencies, rules and formulas</summary>
        <div className="tbls">
          <Shut title="Formulas"><table className="tbl fm"><tbody>
            {([
              ["Coating cost", "Finished dia x face length x coating rate / 100"],
              ["Coating rate", "Rate card Std or Min for the roller line, or typed by you"],
              ["Grinding cost", "Finished dia x face length x grinding rate / 100"],
              ["Grinding rate", "Grinding table: type of roller, else by dia (100-500, 500-1000, 1000 and above); Std or Min, or typed"],
              ["Repair cost", "Sides x rate each side + other repair charges"],
              ["Repair rate", "Repair table: bearing seat / shaft repair, or shaft change by roller dia; Std or Min, or typed"],
              ["Total (one roller)", "Re-coating + Grinding + Repair, only for the job work types asked; NA if any of them is NA"],
              ["Total for the quantity", "Total x quantity"],
            ] as [string, string][]).map(([a, b]) => <tr key={a}><td>{a}</td><td>{b}</td></tr>)}
          </tbody></table></Shut>
          <div style={{ display: "grid", gap: 8 }}>
            <Shut title="Missing / to confirm"><ul>
              {r.missing.length ? r.missing.map((m, k) => <li key={k}><b style={{ color: "var(--red)" }}>{m.item}</b> <span style={{ color: "var(--mut)" }}>Ask: {m.ask}</span></li>) : <li style={{ color: "var(--ok)", fontWeight: 700 }}>Nothing missing</li>}
            </ul></Shut>
            <Shut title="What depends on what"><table className="tbl fm"><tbody>
              {([["Job work type", "Which of the three sections count in the total"], ["Roller line", "Coating name, thickness, hardness and the Std / Min coating rate"], ["Finished dia", "Grinding type (when not a named roller) and shaft change type"], ["Rate to use", "Std or Min in each section"]] as [string, string][]).map(([a, b]) => <tr key={a}><td>{a}</td><td>{b}</td></tr>)}
            </tbody></table></Shut>
          </div>
          <div style={{ display: "grid", gap: 8 }}>
            <Shut title="Grinding rates (Rs per sq cm basis)"><table className="tbl"><thead><tr><th>Type</th><th>Min</th><th>Std</th></tr></thead><tbody>
              {T.grindingRates.map((g) => <tr key={g.key} className={g.key === r.grindKey ? "hit" : ""}><td>{g.type}</td><td>{g.min}</td><td>{g.std}</td></tr>)}
            </tbody></table></Shut>
            <Shut title="Repair rates (Rs each side)"><table className="tbl"><thead><tr><th>Type</th><th>Min</th><th>Std</th></tr></thead><tbody>
              {T.repairRates.map((g) => <tr key={g.key} className={g.key === r.repairKey ? "hit" : ""}><td>{g.type}</td><td>{fmt(g.min)}</td><td>{fmt(g.std)}</td></tr>)}
            </tbody></table></Shut>
            <Shut title="Re-coating rate card"><div className="tw"><table className="tbl"><thead><tr><th>Roller | Coating</th><th>Thick</th><th>Min</th><th>Std</th></tr></thead><tbody>
              {T.rateCard.map((x, k) => <tr key={k} className={k === i.line ? "hit" : ""}><td>{x.section} | {x.roller} | {x.coating}</td><td>{x.thickness ?? "Ask"}</td><td>{x.min ?? "Ask"}</td><td>{x.std ?? "Ask"}</td></tr>)}
            </tbody></table></div></Shut>
          </div>
        </div>
      </details>
    </div>
  );
}
