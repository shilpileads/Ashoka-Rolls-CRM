"use client";
import { useCallback, useState } from "react";
import { CompanyField, DateField, ManagerField } from "./EnqEdit";
import { costNewRoll, NEW_ROLL_MARGIN } from "@/lib/costDash/newRoll";
import { fmt } from "@/lib/costDash/format";
import type { Metal, NewRollInput, Tables } from "@/lib/costDash/types";
import { Card, Chips, COLORS, Combo, Num, Out, R, Ro, Rows, Sel, Shut, StackBar, Sub, TableBox, Txt } from "./parts";
import CostSummary from "./CostSummary";
import RollerNote from "./RollerNote";
import FinalPrice from "./FinalPrice";
import { CostBar, useCosting, useDark, type BarProps } from "./useCosting";

const BLANK: Omit<NewRollInput, "client" | "contact" | "enquiryNo" | "salesManager" | "drawingNo"> = {
  line: null, qty: null, dia: null, fl: null, coatThk: null, coatRate: null, rateUse: "Std",
  bearingNo: "", bearingCentre: null, bearingHouse: null, sleeve: "", pipeMetal: "", hubMetal: "", shaftMetal: "", shrinkHub: false, flanges: false,
  pipeThk: null, rawFinish: "", shaftOd: null, shaftLen: null, marginPct: NEW_ROLL_MARGIN, sleeveCost: null, otherWhat: "", otherAmount: null,
};

function MetalCol({ label, bad, faded, suggested, value, opts, onPick }: { label: string; bad?: boolean; faded?: boolean; suggested?: boolean; value: Metal; opts: [Metal, string][]; onPick: (m: Metal) => void }) {
  return (
    <div style={faded ? { opacity: 0.3 } : undefined}>
      <div style={{ fontWeight: 700, fontSize: 11, marginBottom: 2 }} className={bad ? "miss" : ""}>{label}</div>
      <div style={{ display: "flex", gap: 3 }}>
        {opts.map(([v, l]) => <button key={v} type="button" className={`mb${value === v ? (suggested ? " sug" : " act") : ""}`} onClick={() => onPick(value === v ? "" : v)}>{l}</button>)}
      </div>
    </div>
  );
}

export default function NewRollDashboard({ tables: T, initial, initialTyped, bar, picked }: { tables: Tables; initial: NewRollInput; initialTyped: string[]; bar: BarProps; picked: string }) {
  const compute = useCallback((i: NewRollInput) => costNewRoll(i, T), [T]);
  const blank = { ...BLANK, client: initial.client, contact: initial.contact, enquiryNo: initial.enquiryNo, salesManager: initial.salesManager, drawingNo: initial.drawingNo } as NewRollInput;
  const c = useCosting<NewRollInput, ReturnType<typeof costNewRoll>>({ initial, blank, initialTyped, compute, props: bar });
  const { inputs: i, result: r, set } = c;
  const [dark, toggleDark] = useDark();
  const [pick, setPick] = useState<number | null>(null);
  const st = r.decided.pipe === "Steel", ci = r.decided.pipe === "Cast iron";
  const na = (k: string) => r.na.includes(k);
  const rateOf = (m: string) => T.metalRates.find((x) => x.metal === m)?.rate;
  /** a plain written hint under a Steel metal rate box (the box itself is typed by hand) */
  const steelHint = (on: boolean) => (on ? <div style={{ fontSize: 10, color: "var(--mut)", marginTop: 1 }}>80 or 95</div> : null);
  /** A calculated box: shows the automatic value until you type; a typed value wins and clearing it returns to automatic. */
  const OvNum = (k: string, auto: number | null) => (
    <Num value={i.ov?.[k] ?? null} amber={i.ov?.[k] == null && auto != null} bad={i.ov?.[k] == null && auto == null} placeholder={auto != null ? fmt(auto) : "NA"}
      onChange={(v) => set({ ov: { ...(i.ov ?? {}), [k]: v } }, "ov." + k)} />
  );

  const ptIdx = r.ptRow ? T.pipeThickness.indexOf(r.ptRow) : -1;
  const ptHit = pick != null && i.pipeThk != null ? pick : ptIdx;
  const sizes = [...new Set(T.flangeWeight.map((x) => x.size))].sort((a, b) => a - b);
  const mIdx = r.machRow ? T.machining.indexOf(r.machRow) : -1;
  const hIdx = r.hubRow ? T.hubWeight.indexOf(r.hubRow) : -1;
  // which rule decided the metal: rule 1 only when the enquiry / drawing gave it; a metal clicked by hand says so instead
  const byHand = c.typed.includes("pipeMetal") || c.typed.includes("shaftMetal");
  const ap = byHand ? 0 : i.pipeMetal || i.shaftMetal ? 1 : r.decided.rule >= 2 ? r.decided.rule : 0;

  return (
    <div className={`cd${dark ? " dark" : ""}`}>
      <CostSummary company={i.client} clientKind={bar.clientKind} contact={i.contact} manager={i.salesManager} work={"New roller"} roller={[r.line?.roller, r.line?.coating ? `(${r.line.coating})` : "", i.dia != null && i.fl != null ? `${fmt(i.dia)} x ${fmt(i.fl)} mm` : "", i.qty != null ? `Qty ${i.qty}` : ""].filter(Boolean).join(" · ")}
        otherLines={bar.rolls.filter((x) => x.id !== bar.rollId).map((x) => x.label.replace(/^Roller line /, "Line "))} date={i.enquiryNo} total={i.finalPrice ?? r.total} totalNote={i.finalPrice != null && r.total != null ? `As per costing: Rs ${fmt(Math.round(r.total))}` : undefined} approvedBy={c.status === "approved" ? bar.approvedBy ?? "MD" : null} approvedAt={bar.approvedAtTxt} />
      <div className="top"><div><h1>New roller costing</h1><div style={{ color: "var(--mut)" }}>One roller costed. Everything comes from the saved enquiry; type only what is red or what you want to change. Red = missing (NA), amber = from the rate card or a table.</div></div></div>
      <CostBar p={bar} status={c.status} saved={c.saved} savedAt={c.savedAt} onSave={c.saveNow} err={c.err} total={i.finalPrice ?? r.total} onApprove={c.approve} onUnapprove={c.unapprove} onClear={c.clear} dark={dark} onDark={toggleDark} />
      {picked ? <div className="note" style={{ paddingLeft: 0 }}>Picked automatically: {picked}</div> : null}
      <datalist id="cd-contacts">{(bar.contactOptions ?? []).map((o) => <option key={o} value={o} />)}</datalist>
      <RollerNote roller={r.line?.roller ?? ""} coating={r.line?.coating ?? ""} dia={i.dia} fl={i.fl} metal={r.decided.pipe} />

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
          <R l="Coating thickness (mm)" tip="Rule 1: in the drawing / enquiry. Rule 2: else the rate card, higher end of the range. You can type your own.">
            <Combo lines={T.rateCard} line={i.line} field="thickness" typed={i.coatThk} amber={r.coatThkSrc === "card"} bad={r.coatThk == null} onPick={(x) => set({ line: x }, "line")} onType={(v) => set({ coatThk: v }, "coatThk")} />
          </R>
          <R l="Coating hardness" tip="FROM RATE CARD"><Combo lines={T.rateCard} line={i.line} field="hardness" onPick={(x) => set({ line: x }, "line")} /></R>
          <R l="Quantity" tip="FROM ENQUIRY (costing is for 1 roller; a blank quantity is not a missing item)"><Num value={i.qty} onChange={(v) => set({ qty: v }, "qty")} /></R>
          <R l="Finished dia (mm)" tip="FROM ENQUIRY"><Num value={i.dia} bad={na("dia")} onChange={(v) => set({ dia: v }, "dia")} /></R>
          <R l="Face length (mm)" tip="FROM ENQUIRY"><Num value={i.fl} bad={na("fl")} onChange={(v) => set({ fl: v }, "fl")} /></R>
          <R l="Pipe OD for quotation (mm)" tip="The pipe OD on this sheet plus 15 mm. The quotation picks this one up. Type to change it.">{OvNum("quoteOd", i.ov?.quoteOd == null ? r.quoteOd : null)}</R>
          <R l="Bearing number" tip="FROM ENQUIRY (NA if not given)"><Txt value={i.bearingNo} bad={na("bearingNo")} onChange={(v) => set({ bearingNo: v }, "bearingNo")} /></R>
          <R l="Bearing centre (mm)" tip="FROM ENQUIRY / DRAWING"><Num value={i.bearingCentre} bad={na("bearingCentre")} onChange={(v) => set({ bearingCentre: v }, "bearingCentre")} /></R>
          <R l="Bearing house (mm)" tip="FROM ENQUIRY / DRAWING"><Num value={i.bearingHouse} bad={na("bearingHouse")} onChange={(v) => set({ bearingHouse: v }, "bearingHouse")} /></R>
          <R l="Sleeve" tip="FROM ENQUIRY"><Txt value={i.sleeve} bad={na("sleeve")} onChange={(v) => set({ sleeve: v }, "sleeve")} /></R>
        </Rows></Card>

        <Card title="Metals" sub="from the drawing, else ask the technical manager"><Rows>
          <tr><td colSpan={2} style={{ padding: "4px 6px" }}>
            <div style={{ display: "grid", gridTemplateColumns: "repeat(3,1fr)", gap: "4px 8px" }}>
              <MetalCol label="Pipe metal" suggested={!i.pipeMetal && !!r.decided.pipe} bad={!r.decided.pipe} value={i.pipeMetal || r.decided.pipe} opts={[["Steel", "Steel"], ["Cast iron", "Iron"]]} onPick={(m) => set({ pipeMetal: m }, "pipeMetal")} />
              <MetalCol label="Hub metal" suggested={!i.hubMetal} value={i.hubMetal || (i.shrinkHub ? "Steel" : "Cast iron")} opts={[["Cast iron", "CI"], ["Steel", "Steel"]]} onPick={(m) => set({ hubMetal: m }, "hubMetal")} />
              <MetalCol label="Shaft metal" faded={!r.shaftOn} bad={r.shaftOn && !r.decided.shaft} value={i.shaftMetal || r.decided.shaft} opts={[["Steel", "Steel"], ["Cast iron", "Iron"]]} onPick={(m) => set({ shaftMetal: m }, "shaftMetal")} />
            </div>
          </td></tr>
          <tr><td colSpan={2} style={{ padding: "4px 6px" }}>
            <ul className="rules" style={{ margin: 0, padding: 0 }}>
              <li className={ap === 1 ? "on" : ""}>1. Pipe (and shaft) material written on the drawing{ap === 1 ? " (this one)" : ""}</li>
              <li className={`clk${ap === 2 ? " on" : ""}`} onClick={() => set({ shrinkHub: !i.shrinkHub, flanges: false }, "shrinkHub")}>2. Drawing shows a shrink-fitted hub = Steel</li>
              <li className={`clk${ap === 3 ? " on" : ""}`} onClick={() => set({ flanges: !i.flanges, shrinkHub: false }, "flanges")}>3. Drawing shows flanges and bolts = Cast iron</li>
            </ul>
          </td></tr>
          {byHand ? <tr><td colSpan={2} style={{ padding: "2px 6px" }}><div className="asm" style={{ borderRadius: 4, padding: "3px 6px", fontSize: 11.5 }}>Metal chosen by you here, not from the drawing. Click the highlighted button again to go back to the rules.</div></td></tr> : null}
          <tr><td colSpan={2} style={{ padding: "4px 6px", color: "var(--mut)" }}>
            <ul className="rules" style={{ margin: 0, padding: 0 }}>
              <li>4. Dia 800 and above: Cast iron pipe (about 90% of cases); dia 1200-1500 is always Cast iron</li>
              <li>5. Shell thickness above 60 mm is usually Cast iron, up to 60 mm Steel</li>
              <li>6. Below dia 800, Cast iron is used, if at all, only in press / size press / touch / BDR / blind drill / suction rollers; any other roller is Steel</li>
            </ul>
          </td></tr>
        </Rows></Card>
      </div>

      <div className="grid">
        <Card title="1. Pipe"><Rows>
          <R l="Pipe OD (mm)" tip="Finished dia - 2 x coating thickness (+ 30 mm machining for a Cast iron pipe, built in). Type to override."><Num value={i.pipeOdOv ?? null} amber={r.odSrc === "rule"} bad={r.od == null} placeholder={r.od != null ? String(r.od) : "NA"} onChange={(v) => set({ pipeOdOv: v }, "pipeOdOv")} /></R>
          <tr><td colSpan={2} style={{ padding: "1px 6px 3px", fontSize: 10, lineHeight: 1.35, color: "var(--mut)" }}>
            <div style={{ fontWeight: r.decided.pipe === "Steel" ? 700 : 400 }}>Steel pipe: OD = dia − 2 × coating thk{i.dia != null && r.coatThk != null ? ` = ${fmt(i.dia)} − 2 × ${fmt(r.coatThk)} = ${fmt(i.dia - 2 * r.coatThk)}` : ""}</div>
            <div style={{ fontWeight: r.decided.pipe === "Cast iron" ? 700 : 400 }}>Cast iron pipe: OD = dia − 2 × coating thk + 30 mm machining{i.dia != null && r.coatThk != null ? ` = ${fmt(i.dia)} − 2 × ${fmt(r.coatThk)} + 30 = ${fmt(i.dia - 2 * r.coatThk + 30)}` : ""}</div>
            <div>Weight = (OD − thk) × thk × 3.14 × 7.8 × length / 1,000,000</div>
          </td></tr>
          <R l="Pipe thickness (mm)" tip="FROM ENQUIRY, else the average of the table range for the next size up pipe OD. Type to override.">
            <Num value={i.pipeThk} placeholder={r.ptSrc === "table" && r.pt != null ? String(r.pt) : "auto"} onChange={(v) => { setPick(null); set({ pipeThk: v }, "pipeThk"); }} />
          </R>
          <TableBox title="Pipe thickness table: which row was picked" note={r.od == null ? "Needs finished dia and coating thickness first (Pipe OD = dia - 2 x thickness, plus 30 mm for a Cast iron pipe)."
            : r.ptNote ? `Pipe OD ${fmt(r.od)}. ${r.ptNote}.` : r.ptRow ? `Pipe OD ${fmt(r.od)}${r.ptRow.upTo === r.od ? " is in the table" : ` is not in the table, so the next size up ${r.ptRow.upTo} is used`}: range ${r.ptRow.range ?? "NA"} mm${!r.ptRow.range ? " (no range: ask Mohit or the sales manager)" : i.pipeThk != null ? `. Thickness typed: ${i.pipeThk} mm (table not used).` : `. Average ${r.pt} mm is used.`}` : `Pipe OD ${fmt(r.od)} is above the table.`}>
            <Chips items={T.pipeThickness.map((x) => `${x.upTo}: ${x.range ?? "NA"}`)} hit={ptHit} onPick={(k) => {
              const row = T.pipeThickness[k]; if (!row.range) return;
              if (pick === k) { setPick(null); set({ pipeThk: null }, "pipeThk"); } else { const a = row.range.split("-"); setPick(k); set({ pipeThk: (+a[0] + +a[1]) / 2 }, "pipeThk"); }
            }} />
          </TableBox>
          <R l="Pipe ID (mm)" tip="Pipe OD - 2 x pipe thickness">{OvNum("pipeId", i.ov?.pipeId == null ? r.id : null)}</R>
          <R l="Pipe length (mm)" tip={(i.rulesV ?? 0) >= 1 ? "Face length + 70 mm (every pipe is cut 70 mm longer). Type to change it." : "Face length. Type to change it."}>{OvNum("pipeLength", i.ov?.pipeLength == null ? r.pipeLen : null)}</R>
          <R l="Pipe weight (kg)" tip="(Pipe OD - thickness) x thickness x 3.14 x 7.8 x length / 1,000,000. Type to override."><Num value={i.pipeWeightOv ?? null} amber={r.pipeWeightSrc === "rule"} bad={r.pipeWeight == null} placeholder={r.pipeWeight != null ? fmt(r.pipeWeight) : "NA"} onChange={(v) => set({ pipeWeightOv: v }, "pipeWeightOv")} /></R>
          <R l="Metal rate (Rs/kg)" tip="Steel 95, Cast iron 115 from the metal rates table (the hub has its own Cast iron rate, 90). Type to change it for this costing."><Num value={i.pipeRateOv ?? null} amber={i.pipeRateOv == null && r.pipeRate != null} bad={r.pipeRate == null} placeholder={r.pipeRate != null ? String(r.pipeRate) : "NA"} onChange={(v) => set({ pipeRateOv: v }, "pipeRateOv")} />{steelHint(r.decided.pipe === "Steel")}</R>
          <R l="PIPE COST" tip="Pipe weight x metal rate" cls="cost">{OvNum("pipeCost", i.ov?.pipeCost == null ? r.pipeCost : null)}</R>
        </Rows></Card>

        <Card title={st ? "2. Hub (pipe metal = Steel)" : ci ? "2. Flange (pipe metal = Cast iron)" : "2. Hub / Flange"}><Rows>
          <Sub>Hub (pipe metal = Steel)</Sub>
          <tr style={{ opacity: ci ? 0.3 : 1 }}><td colSpan={2} style={{ padding: 0 }}><Rows>
            <TableBox title="Hub weight table" note={!st ? "Not applicable: pipe metal is not Steel." : r.od == null ? "Needs pipe OD first." : r.hubRow ? `Pipe OD ${fmt(r.od)}${r.hubRow.upTo === r.od ? " is in the table" : ` is not in the table, so the next size up ${r.hubRow.upTo} is used`}: hub weight ${r.hubRow.kg} kg.` : "Pipe OD is above the table."}>
              <Chips items={T.hubWeight.map((x) => `${x.upTo}: ${x.kg} kg`)} hit={st ? hIdx : -1} />
            </TableBox>
            <R l="Hub weight (kg)" tip="Hub table: pipe OD next size up. Type to override."><Num value={i.hubWeightOv ?? null} amber={r.hubWeightSrc === "table"} bad={st && r.hubWeight == null} placeholder={st ? (r.hubWeight != null ? String(r.hubWeight) : "NA") : "Not applicable"} onChange={(v) => set({ hubWeightOv: v }, "hubWeightOv")} /></R>
            <R l="Hub rate (Rs/kg)" tip="By hub metal. Type to change it for this costing."><Num value={i.hubRateOv ?? null} amber={i.hubRateOv == null && r.hubRate != null} bad={st && r.hubRate == null} placeholder={st ? (r.hubRate != null ? String(r.hubRate) : "NA") : "Not applicable"} onChange={(v) => set({ hubRateOv: v }, "hubRateOv")} />{steelHint(r.decided.hub === "Steel")}</R>
            <R l="HUB COST" tip="Hub weight x metal rate" cls="cost">{st ? OvNum("hubCost", i.ov?.hubCost == null ? r.hubCost : null) : <Out v="Not applicable" bad={false} />}</R>
          </Rows></td></tr>
          <tr style={{ height: 16 }}><td colSpan={2} style={{ padding: 0, background: "transparent" }} /></tr>
          <Sub>Flange (pipe metal = Cast iron)</Sub>
          <tr style={{ opacity: st ? 0.3 : 1 }}><td colSpan={2} style={{ padding: 0 }}><Rows>
            <TableBox title="Flange weight table (raw)" note={!ci ? "Not applicable: pipe metal is not Cast iron." : r.od == null ? "Needs pipe OD first." : r.flangeSize ? `Pipe OD ${fmt(r.od)} uses the ${r.flangeSize} dia rows${r.bearingSize != null ? `; bearing ${r.bearingSize}` : ""}${r.bearingSizeSrc === "rule" ? " (standard for this dia: click a row to change)" : ""}. Click a row to use it.` : "Pipe OD is above the table."}>
              <div className="tw"><table className="tbl"><thead><tr><th>Dia</th><th>Bearing</th><th>Raw wt (kg)</th></tr></thead><tbody>
                {[...T.flangeWeight].sort((x, y) => x.size - y.size || x.bearing - y.bearing).map((x, k, arr) => {
                  const first = k === 0 || arr[k - 1].size !== x.size;
                  const sel = ci && x.size === r.flangeSize && x.bearing === r.bearingSize;
                  return (
                    <tr key={`${x.size}-${x.bearing}`} data-pick className={sel ? "hit" : ""} style={ci && !sel && x.size === r.flangeSize ? { background: "var(--hl)" } : undefined}
                      onClick={() => set(sel && (i.flangeSizeOv != null || i.bearingSizeOv != null) ? { flangeSizeOv: null, bearingSizeOv: null } : { flangeSizeOv: x.size, bearingSizeOv: x.bearing }, ["flangeSizeOv", "bearingSizeOv"])}>
                      <td>{first ? x.size : ""}</td><td>{x.bearing}</td><td>{x.raw != null ? fmt(x.raw) : "NA"}</td>
                    </tr>
                  );
                })}
              </tbody></table></div>
            </TableBox>
            <R l="Flange weight, raw (kg)" tip="Flange table (raw weight): flange size + bearing size. Type to override."><Num value={i.flangeWeightOv ?? null} amber={r.flangeWeightSrc === "table"} bad={ci && r.flangeWeight == null} placeholder={ci ? (r.flangeWeight != null ? fmt(r.flangeWeight) : "NA") : "Not applicable"} onChange={(v) => set({ flangeWeightOv: v }, "flangeWeightOv")} /></R>
            <R l="Flange rate (Rs/kg)" tip="The flange is C.S (cast steel): Rs 100 per kg (a costing made before this rule keeps the Cast iron rate). Type to change it for this costing."><Num value={i.flangeRateOv ?? null} amber={i.flangeRateOv == null && r.flangeRate != null} bad={ci && r.flangeRate == null} placeholder={ci ? (r.flangeRate != null ? String(r.flangeRate) : "NA") : "Not applicable"} onChange={(v) => set({ flangeRateOv: v }, "flangeRateOv")} /></R>
            <R l="FLANGE COST" tip={`Flange weight x flange rate (${r.flangeRate ?? rateOf("Cast iron") ?? 115})`} cls="cost">{ci ? OvNum("flangeCost", i.ov?.flangeCost == null ? r.flangeCost : null) : <Out v="Not applicable" bad={false} />}</R>
          </Rows></td></tr>
        </Rows></Card>

        <Card title="3. Shaft" className={r.shaftOn ? "" : "noshaft"}><Rows>
          {r.shaftOn ? null : <tr><td colSpan={2} style={{ padding: "4px 6px", color: "var(--mut)" }}>Not needed: a Cast iron pipe takes flanges, so no shaft is calculated. Only a roller with a hub (Steel pipe) has a shaft costed.</td></tr>}
          <R l="Shaft OD (mm)" tip="FROM ENQUIRY, else sales / technical manager. Else last 2 digits of the bearing number x 6.5.">
            <Num value={i.shaftOd} bad={na("shaftOd")} amber={r.shaftOdSrc === "rule"} placeholder={r.shaftOdSrc === "rule" && r.shaftOd != null ? String(r.shaftOd) : ""} onChange={(v) => set({ shaftOd: v }, "shaftOd")} />
          </R>
          <R l="Shaft length (mm)" tip="Worked out from the drawing (see below). Type a length to replace it."><Num value={i.shaftLen} bad={na("shaftLen")} amber={r.shaftLenSrc === "rule"} placeholder={r.shaftLenSrc === "rule" && r.shaftLen != null ? String(r.shaftLen) : ""} onChange={(v) => set({ shaftLen: v }, "shaftLen")} /></R>
          {r.shaftOn && r.shaftWork?.length ? <tr><td colSpan={2} style={{ padding: "6px 8px", fontSize: 12, lineHeight: 1.6 }}>{r.shaftWork.map((l, k) => <div key={k}>{l}</div>)}</td></tr> : null}
          <R l="Shaft weight (kg)" tip="OD x OD x 3.14 x 7.8 x length / 4,000,000. Type to override."><Num value={i.shaftWeightOv ?? null} amber={r.shaftWeightSrc === "rule"} bad={r.shaftWeight == null} placeholder={r.shaftWeight != null ? fmt(r.shaftWeight) : "NA"} onChange={(v) => set({ shaftWeightOv: v }, "shaftWeightOv")} /></R>
          <R l="Metal rate (Rs/kg)" tip="By shaft OD: below 220 mm Rs 80, 220 mm and above Rs 95. Type to change it for this costing."><Num value={i.shaftRateOv ?? null} amber={i.shaftRateOv == null && r.shaftRate != null} bad={r.shaftOn && r.shaftRate == null} placeholder={r.shaftRate != null ? String(r.shaftRate) : "NA"} onChange={(v) => set({ shaftRateOv: v }, "shaftRateOv")} />{steelHint(r.decided.shaft === "Steel")}</R>
          <R l="SHAFT COST" tip="Shaft weight x rate" cls="cost">{r.shaftOn ? OvNum("shaftCost", i.ov?.shaftCost == null ? r.shaftCost : null) : <Out v="Not applicable" bad={false} />}</R>
        </Rows></Card>
      </div>

      <div className="grid">
        <Card title="4. Value addition"><Rows>
          <R l="Value addition %" tip="Rule: 40% unless changed"><Num value={i.marginPct} onChange={(v) => set({ marginPct: v }, "marginPct")} /></R>
          <R l="VALUE ADDITION" tip="(Pipe + Hub or Flange + Shaft) x Value addition % / 100" cls="cost">{OvNum("margin", i.ov?.margin == null ? r.margin : null)}</R>
        </Rows></Card>

        <Card title="5. Coating"><Rows>
          <R l="Rate to use" tip="Std unless Min"><Sel value={i.rateUse} options={[["Std", "Std"], ["Min", "Min"]]} onChange={(v) => set({ rateUse: v as "Std" | "Min" })} /></R>
          <R l="Coating rate (Rs/sq cm)" tip="Fills from the rate card (Std or Min). Type your own to override.">
            <Num value={i.coatRate} bad={na("coatRate")} amber={r.coatRateSrc === "card"} placeholder={r.coatRateSrc === "card" && r.coatRate != null ? String(r.coatRate) : r.line ? "Ask Mohit" : "NA"} onChange={(v) => set({ coatRate: v }, "coatRate")} />
          </R>
          <R l="COATING COST" tip="Dia x face length x rate / 100" cls="cost">{OvNum("coatCost", i.ov?.coatCost == null ? r.coatCost : null)}</R>
        </Rows></Card>

        <Card title="6. Machining"><Rows>
          <TableBox title="Machining table: which row was picked" note={i.dia == null ? "Needs finished dia first." : r.machRow ? `Finished dia ${fmt(i.dia)}${r.machRow.upTo === i.dia ? " is in the table" : ` is not in the table, so the next size up ${r.machRow.upTo} is used`}: machining Rs ${fmt(r.machRow.cost)}.` : "Finished dia is above the table."}>
            <Chips items={T.machining.map((x) => `up to ${x.upTo}: Rs ${fmt(x.cost)}`)} hit={mIdx} />
          </TableBox>
          <R l="Finished dia (mm)" tip="From roller details (the same box)"><Num value={i.dia} onChange={(v) => set({ dia: v }, "dia")} /></R>
          <R l="MACHINING COST" tip="Machining table: finished dia next size up" cls="cost">{OvNum("machCost", i.ov?.machCost == null ? r.machCost : null)}</R>
        </Rows></Card>
      </div>

      <div className="grid">
        <Card title="7. Other"><Rows>
          <R l="Sleeve cost" tip="TYPED"><Num value={i.sleeveCost} onChange={(v) => set({ sleeveCost: v }, "sleeveCost")} /></R>
          <R l="Other charges: what" tip="TYPED"><Txt value={i.otherWhat} onChange={(v) => set({ otherWhat: v }, "otherWhat")} /></R>
          <R l="Other charges (Rs)" tip="TYPED. Optional. Left blank, nothing is added to the total."><Num value={i.otherAmount} onChange={(v) => set({ otherAmount: v }, "otherAmount")} /></R>
        </Rows></Card>

        <Card title="8. Total cost" sub="one roller" className="two">
          <div style={{ padding: "6px 8px" }}>
            <div className="tot" style={{ color: r.total == null ? "var(--red)" : "var(--fg)" }}>{r.total == null ? "NA" : "Rs " + fmt(Math.round(r.total))}</div>
            <div style={{ color: "var(--mut)", fontSize: 11 }}>{r.total == null ? `NA because: ${r.missing.length ? "the red items are missing." : "a value could not be worked out."}` : "Pipe + Hub or Flange + Shaft + Value addition + Coating + Machining + Sleeve + Other charges."}</div>
            <StackBar parts={r.parts} colors={COLORS} />
            <table><tbody>
              {r.parts.map((p, k) => (
                <tr key={p.key}><td className="l"><i style={{ display: "inline-block", width: 8, height: 8, borderRadius: 2, marginRight: 5, background: COLORS[k] }} />{p.label}</td>
                  <td style={{ textAlign: "right" }} className={p.value == null ? "miss" : ""}><b>{p.value == null ? "NA" : fmt(Math.round(p.value))}</b></td></tr>
              ))}
              {r.sleeveCost ? <tr><td className="l">Sleeve</td><td style={{ textAlign: "right" }}><b>{fmt(r.sleeveCost)}</b></td></tr> : null}
              {r.otherAmount ? <tr><td className="l">Other</td><td style={{ textAlign: "right" }}><b>{fmt(r.otherAmount)}</b></td></tr> : null}
            </tbody></table>
            <FinalPrice costing={r.total} value={i.finalPrice ?? null} reason={i.finalReason ?? ""} onValue={(v) => set({ finalPrice: v }, "finalPrice")} onReason={(v) => set({ finalReason: v }, "finalReason")} adjMode={i.finalAdjMode ?? "set"} adjValue={i.finalAdjValue ?? null} onAdj={(m, v) => set({ finalAdjMode: m, finalAdjValue: v }, "finalAdj")} />
          </div>
        </Card>
      </div>

      <details className="dep">
        <summary>Dependencies, rules and formulas</summary>
        <div className="tbls">
          <Shut title="Formulas"><table className="tbl fm"><tbody>
            {([
              ["Pipe OD", "Finished dia - 2 x coating thickness; + 30 mm machining allowance for a Cast iron pipe only, none for Steel (editable)"],
              ["Coating thickness", "Enquiry / drawing, else rate card higher end of the range, else typed by you"],
              ["Pipe thickness", "Enquiry / typed, else average of the table range for the next size up pipe OD"],
              ["Pipe ID", "Pipe OD - 2 x pipe thickness"],
              ["Pipe weight (kg)", "(Pipe OD - thickness) x thickness x 3.14 x 7.8 x length / 1,000,000"],
              ["Pipe cost", `Pipe weight x metal rate (Steel ${rateOf("Steel")}, Cast iron ${rateOf("Cast iron")})`],
              ["Hub weight (Steel pipe)", "Hub table, next size up pipe OD"],
              ["Hub cost", `Hub weight x hub rate (hub in Cast iron ${rateOf("Cast iron hub") ?? 90}, hub in Steel ${rateOf("Steel")})`],
              ["Flange (Cast iron pipe)", "Flange table (raw weight): next size up pipe OD + bearing size (last 2 digits of bearing no.; if not in the table for that size, the standard size: 1200 = 68)"],
              ["Flange cost", `Flange weight x ${rateOf("Cast iron")}`],
              ["Shaft OD", "Enquiry / drawing, else last 2 digits of the bearing number x 6.5"],
              ["Shaft weight (kg)", "Shaft OD x Shaft OD x 3.14 x 7.8 x shaft length / 4,000,000"],
              ["Shaft cost", "Shaft weight x metal rate (by the shaft metal). Only when the pipe is Steel (hub); none for a Cast iron pipe (flange)"],
              ["Value addition", "(Pipe + Hub or Flange + Shaft) x Value addition % / 100 (40% unless changed). A flange roller has no shaft in it."],
              ["Coating cost", "Finished dia x face length x coating rate / 100"],
              ["Coating rate", "Rate card Std or Min, or typed by you"],
              ["Machining", "Machining table: finished dia next size up (up to 150 uses 150)"],
              ["Total cost", "Pipe + Hub or Flange + Shaft + Value addition + Coating + Machining + Sleeve + Other charges; NA if any part is NA"],
            ] as [string, string][]).map(([a, b]) => <tr key={a}><td>{a}</td><td>{b}</td></tr>)}
          </tbody></table></Shut>
          <div style={{ display: "grid", gap: 8 }}>
            <Shut title="Missing / to confirm"><ul>
              {r.missing.length || r.conf.length ? <>
                {r.missing.map((m, k) => <li key={k} style={{ color: "var(--red)" }}><b>{m.item}</b> <span style={{ color: "var(--mut)" }}>Ask: {m.ask}</span></li>)}
                {r.conf.map((m, k) => <li key={"c" + k} style={{ color: "var(--amb)" }}>{m}</li>)}
              </> : <li style={{ color: "var(--ok)" }}>Nothing missing.</li>}
            </ul></Shut>
            <Shut title="What depends on what"><table className="tbl fm"><tbody>
              {([["Rate card line", "Roller name, coating name, thickness range, hardness and Std / Min rate"], ["Finished dia + coating thickness", "Pipe OD, so pipe thickness, hub or flange row, pipe weight"], ["Pipe metal", "Steel: hub applies. Cast iron: flange applies"], ["Bearing number", "Flange bearing size, and the shaft OD (last 2 digits x 6.5)"], ["Finished dia", "Machining row and coating cost"]] as [string, string][]).map(([a, b]) => <tr key={a}><td>{a}</td><td>{b}</td></tr>)}
            </tbody></table></Shut>
          </div>
          <div style={{ display: "grid", gap: 8 }}>
            <Shut title={`Flange weight: size ${r.flangeSize ?? "NA"} (pipe OD next size up)`}><div className="tw"><table className="tbl"><thead><tr><th>Size</th><th>Bearing</th><th>Raw kg</th></tr></thead><tbody>
              {T.flangeWeight.map((x, k) => <tr key={k} className={ci && x.size === r.flangeSize && x.bearing === r.bearingSize ? "hit" : ""}><td>{x.size}</td><td>{x.bearing}</td><td>{x.raw ?? "NA"}</td></tr>)}
            </tbody></table></div></Shut>
            <Shut title="Machining by roller dia"><div className="tw"><table className="tbl"><thead><tr><th>Up to dia</th><th>Rs</th></tr></thead><tbody>
              {T.machining.map((x, k) => <tr key={k} className={r.machRow && x.upTo === r.machRow.upTo ? "hit" : ""}><td>{x.upTo}</td><td>{fmt(x.cost)}</td></tr>)}
            </tbody></table></div></Shut>
            <Shut title="Metal rates and shaft rule"><table className="tbl"><tbody>
              {T.metalRates.map((m) => <tr key={m.metal}><td>{m.metal === "Cast iron hub" ? "Cast iron, hub only" : m.metal}{m.metal === "Cast iron" ? " (pipe, shaft, flange)" : ""}</td><td>Rs {m.rate} / kg</td></tr>)}
              <tr><td>Value addition</td><td>40% (changeable)</td></tr>
              <tr><td>Bearing number (no drawing value)</td><td>Shaft OD = last 2 digits x 6.5 (23248K: 48 x 6.5 = 312)</td></tr>
              <tr><td>No bearing size, no drawing</td><td>Ask sales / technical manager</td></tr>
            </tbody></table></Shut>
          </div>
        </div>
      </details>
    </div>
  );
}
