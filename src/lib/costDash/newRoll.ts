import type { Metal, Missing, NewRollInput, NewRollResult, Part, PipeThkRow, Src, Tables } from "./types";

/** First row whose key is greater than or equal to the value ("next size up"); null when the value is above the last row. */
export const nextUp = <T extends { upTo: number }>(rows: T[], v: number): T | null => rows.find((r) => r.upTo >= v) ?? null;
/** Higher end of a thickness range, however it is written: "18-20" and "18 - 20 mm" give 20, "25" and "25 mm" give 25. */
/** True when a thickness was written with its own unit in microns ("100 micron", "100 um"). */
/** Shaft metal rate (Rs/kg) by the shaft OD: below the split Rs 80, at or above it Rs 95. */
export const SHAFT_RATE_SPLIT = 220, SHAFT_RATE_BELOW = 80, SHAFT_RATE_FROM = 95;
export const isMicron = (t: string | null | undefined): boolean => !!t && /micron|µ|\bum\b/i.test(String(t));
/** The upper end of a thickness range, in mm for the sums (a figure in microns is divided by 1000 here only; it is still shown as typed). */
export const upperEnd = (t: string | null): number | null => { const m = t ? String(t).match(/\d+(?:\.\d+)?/g) : null; if (!m) return null; const mx = Math.max(...m.map(Number)); return isMicron(t) ? mx / 1000 : mx; };
const avgOf = (range: string | null): number | null => { if (!range) return null; const a = range.split("-"); return a.length === 2 ? (+a[0] + +a[1]) / 2 : a.length === 1 && Number.isFinite(+a[0]) && a[0].trim() !== "" ? +a[0] : null; };
export const avgThickness = (r: PipeThkRow | null) => (r ? avgOf(r.range) : null);

export const NEW_ROLL_MARGIN = 40;
/** Shaft length: mm of shaft that sits inside the hub on each side: 300 for a roll under 500 mm dia, 500 for a roll of 500 mm dia and above. */
export const SHAFT_BIG_ROLL = 500, SHAFT_INSIDE_BIG = 500, SHAFT_INSIDE_SMALL = 300;
/** Cast iron for the HUB has its own rate (the pipe and the shaft use the Cast iron rate). Used when the metal rates table has no "Cast iron hub" row. */
export const HUB_CI_RATE = 90;
/** A Cast iron pipe is machined from a casting: its OD is the finished OD (dia less the coating both sides) plus this machining allowance, in mm. A Steel pipe gets none. */
export const MACHINING_ALLOWANCE = 30;
/** Cast iron pipe: by default (about 90% of cases) the thickness is not below this for the roller's finished dia (1000 -> 80, 1200 -> 90, 1500 -> 120; in between, the one below), and 5 mm is always added after the table / minimum is chosen. */
export const CI_MIN_THK: { dia: number; min: number }[] = [{ dia: 1000, min: 80 }, { dia: 1200, min: 90 }, { dia: 1500, min: 120 }];
export const ciMinThk = (dia: number): number | null => { let m: number | null = null; for (const r of CI_MIN_THK) if (dia >= r.dia) m = r.min; return m; };
export const CI_PT_EXTRA = 5;
/** Every pipe is cut this much longer than the face length (mm); the costing weighs the longer pipe. */
export const PIPE_LEN_ADD = 70;
/** The flange of a Cast iron pipe is C.S (cast steel), always at this rate (Rs per kg). A costing approved before this rule keeps the Cast iron rate. */
export const FLANGE_CS_RATE = 100;
/** The pipe OD (diameter) printed on the quotation for a Cast iron pipe is this much less than the pipe OD on the costing sheet (the quotation never says it was reduced). */
export const QUOTE_OD_ADD = 15;   // the pipe OD printed on the quotation is the pipe OD used in the costing plus this (10-20 mm; 15 is the middle)
/** The bearing size normally fitted for a flange size, used when the bearing number given is not in the flange table for that size (or none is given). Only sizes known so far. */
export const STD_BEARING: Record<number, number> = { 1200: 68 };

/**
 * The New Roller costing: ONE pure function. Takes the inputs (what the enquiry gave plus what a person typed) and the lookup tables, returns every value, the NA flags and the Missing list.
 * Nothing is assumed: a value that is not given is null / NA. A typed value always wins. The total is NA until every part that counts has a number.
 * The logic is the prototype's calc() ported as is (spec sections 5.2, 5.3, 5.4).
 */
export function costNewRoll(i: NewRollInput, T: Tables): NewRollResult {
  const rate = (m: Metal) => T.metalRates.find((r) => r.metal === m)?.rate ?? null;
  const CI = rate("Cast iron");
  const hubRateOf = (m: Metal) => (m === "Cast iron" ? T.metalRates.find((r) => r.metal === "Cast iron hub")?.rate ?? HUB_CI_RATE : rate(m));
  const L = i.line != null ? T.rateCard[i.line] ?? null : null;
  const dia = i.dia, fl = i.fl;
  const miss: Missing[] = [], na: string[] = [], conf: string[] = [], flags: string[] = [];
  const OV = i.ov ?? {};
  const ovn = (k: string, auto: number | null): number | null => (OV[k] != null ? (OV[k] as number) : auto);   // a typed value always wins

  // coating thickness: typed / enquiry first, else the higher end of the rate card range
  let thk = i.coatThk, thkSrc: Src | null = thk != null ? "typed" : null;
  if (thk == null && L) { const u = upperEnd(L.thickness); if (u != null) { thk = u; thkSrc = "card"; } }

  // metals: rules 1 to 4 decide; the hand-chosen button always overrides; nothing else is ever assumed
  let hint: Metal = "", rule: 0 | 1 | 2 | 3 | 4 | 5 | 6 = 0, why = "not on the drawing: ask the technical manager";
  if (i.shrinkHub) { hint = "Steel"; rule = 2; why = "rule 2: shrink-fitted hub/gudgeons on the drawing"; }
  else if (i.flanges) { hint = "Cast iron"; rule = 3; why = "rule 3: flanges and bolts on the drawing"; }
  else if (dia != null && dia >= 800) {
    hint = "Cast iron"; rule = 4;
    why = dia >= 1200 && dia <= 1500 ? `rule 4: dia ${dia} mm (1200-1500) is always Cast iron pipe` : `rule 4: dia ${dia} mm is 800 and above, so Cast iron pipe in about 90% of cases`;
  }
  else if (i.pipeThk != null && i.pipeThk > 60) { hint = "Cast iron"; rule = 5; why = `rule 5: shell thickness ${i.pipeThk} mm is above 60 mm, so Cast iron pipe`; }
  else if (L && dia != null) {
    // below dia 800: press / size press / touch / BDR / blind drill / suction rollers are Cast iron (flanged, bolted); any other roller is a Steel pipe with shrink-fitted hubs
    const pressType = /press|touch|bdr|blind|suction/i.test(L.roller);
    hint = pressType ? "Cast iron" : "Steel"; rule = 6;
    why = pressType ? `rule 6: ${L.roller} is a press / size press / touch / BDR / suction roller, so Cast iron, flanged and bolted (dia ${dia} mm is below 800)`
      : `rule 6: ${L.roller} is not a press / size press / touch / BDR / suction roller and dia ${dia} mm is below 800, so a Steel pipe with shrink-fitted hubs/gudgeons`;
  }
  const pm: Metal = i.pipeMetal || hint;
  const hm: Metal = i.hubMetal || (i.shrinkHub ? "Steel" : "Cast iron");
  // the shaft is steel: on a Steel pipe it is taken as Steel unless another metal is picked by hand
  const smAuto: Metal = !i.shaftMetal && pm === "Steel" ? "Steel" : "";
  const sm: Metal = i.shaftMetal || smAuto;
  const decided = { pipe: pm, hub: hm, shaft: sm, rule: i.pipeMetal ? (1 as const) : rule, why: (i.pipeMetal ? "rule 1: chosen from the drawing" : why) + (smAuto ? "; shaft: Steel (the shaft of a steel-pipe roller is steel)" : "") };
  if (i.pipeMetal && hint && i.pipeMetal !== hint) conf.push(`Pipe metal chosen by hand differs from the hint (${hint}: ${why}).`);

  // 1 pipe
  // the 30 mm machining allowance is added for a Cast iron pipe only; a Steel pipe gets none (a typed allowance always wins)
  const odAllow = i.odAllow != null ? i.odAllow : pm === "Cast iron" ? MACHINING_ALLOWANCE : 0;
  const finishedOd = dia != null && thk != null ? dia - 2 * thk : null;
  const odAuto = finishedOd != null ? finishedOd + odAllow : null;
  const od = i.pipeOdOv != null ? i.pipeOdOv : odAuto;
  const odSrc: Src | null = i.pipeOdOv != null ? "typed" : odAuto != null ? "rule" : null;
  const ptRow = od != null ? nextUp(T.pipeThickness, od) : null;
  const RV = (i.rulesV ?? 0) >= 1;   // a costing approved before these rules keeps the way it was worked out
  const ptTable = avgThickness(ptRow);
  let ptAvg = ptTable, ptNote: string | null = null;
  if (RV && pm === "Cast iron" && i.pipeThk == null) {
    // Cast iron pipe: the table's thickness, but never below the minimum for the dia, then +5 mm
    const mn = dia != null ? ciMinThk(dia) : null;
    if (ptTable != null || mn != null) {
      const base = Math.max(ptTable ?? 0, mn ?? 0);
      ptAvg = base + CI_PT_EXTRA;
      ptNote = `Cast iron pipe, taken by default: ${base} mm (${mn != null && (ptTable ?? 0) < mn ? `table ${ptTable ?? "NA"}, usual minimum for dia ${dia} is ${mn}` : `from the table${mn != null ? `, above the usual minimum ${mn}` : ""}`}) + ${CI_PT_EXTRA} mm = ${ptAvg} mm`;
    }
  }
  const pt = i.pipeThk != null ? i.pipeThk : ptAvg;
  const ptSrc: Src | null = i.pipeThk != null ? "typed" : ptAvg != null ? "table" : null;
  const id = ovn("pipeId", od != null && pt != null ? od - 2 * pt : null);

  const plen = ovn("pipeLength", fl != null ? fl + (RV ? PIPE_LEN_ADD : 0) : null);   // face length + 70 mm
  // the pipe OD the quotation prints: the pipe OD used in the costing plus 15 mm, for every pipe (a costing made under the older rules keeps the finished OD)
  const qod = ovn("quoteOd", od != null && finishedOd != null ? (RV ? od + QUOTE_OD_ADD : finishedOd) : null);
  const pwAuto = od != null && pt != null && plen != null ? ((od - pt) * pt * 3.14 * 7.8 * plen) / 1e6 : null;
  const pw = i.pipeWeightOv != null ? i.pipeWeightOv : pwAuto;
  const pwSrc: Src | null = i.pipeWeightOv != null ? "typed" : pwAuto != null ? "rule" : null;
  const pr = i.pipeRateOv != null ? i.pipeRateOv : pm ? rate(pm) : null;
  const pc = ovn("pipeCost", pw != null && pr != null ? pw * pr : null);

  // 2 hub / flange
  const bn = (i.bearingNo || "").replace(/\D/g, "");
  const bsAuto = bn.length >= 2 ? +bn.slice(-2) : null;
  let bs: number | null = i.bearingSizeOv != null ? i.bearingSizeOv : bsAuto, bsSrc: Src | null = i.bearingSizeOv != null ? "typed" : bsAuto != null ? "rule" : null;
  const hubRow = od != null ? nextUp(T.hubWeight, od) : null;
  const hwAuto = hubRow ? hubRow.kg : null;
  const hw0 = i.hubWeightOv != null ? i.hubWeightOv : hwAuto;
  const hwSrc: Src | null = i.hubWeightOv != null ? "typed" : hwAuto != null ? "table" : null;
  let hw: number | null = null, hr: number | null = null, hc: number | null = null, fsz: number | null = null, fw: number | null = null, fc: number | null = null;
  let fszSrc: Src | null = null, fwSrc: Src | null = null, fRate: number | null = null;
  // the flange metal: C.S (cast steel) unless Cast iron is picked; a costing approved before the C.S rule stays Cast iron
  const fMetal: "C.S" | "Cast iron" = i.flangeMetal ? i.flangeMetal : RV ? "C.S" : "Cast iron";
  if (pm === "Steel") { hr = i.hubRateOv != null ? i.hubRateOv : hubRateOf(hm); hw = hw0; hc = ovn("hubCost", hw != null && hr != null ? hw * hr : null); }
  else if (pm === "Cast iron") {
    const sizes = [...new Set(T.flangeWeight.map((r) => r.size))].sort((a, b) => a - b);
    // the flange size: the table size NEAREST to the pipe OD (1230 takes 1200, not 1400); exactly midway takes the larger and asks to confirm. Above the largest size: type it.
    // A costing approved before this rule keeps the next size up.
    let f0: number | null = null;
    if (od != null && sizes.length) {
      if ((i.rulesV ?? 0) >= 2) {
        if (od <= sizes[sizes.length - 1]) {
          f0 = sizes.reduce((best, x) => (Math.abs(x - od) <= Math.abs(best - od) ? x : best), sizes[0]);
          const tie = sizes.find((x) => x !== f0 && Math.abs(x - od) === Math.abs((f0 as number) - od));
          if (i.flangeSizeOv == null && f0 !== od) conf.push(tie != null ? `Pipe OD ${od} is exactly midway between flange sizes ${tie} and ${f0}: ${f0} is taken, please confirm.` : `Flange size ${f0} taken: the table size nearest to pipe OD ${od}.`);
        }
      } else f0 = sizes.find((x) => x >= od) ?? null;
    }
    fsz = i.flangeSizeOv != null ? i.flangeSizeOv : f0; fszSrc = i.flangeSizeOv != null ? "typed" : f0 != null ? "table" : null;
    let fwAuto: number | null = null;
    if (fsz != null) {
      const rows = T.flangeWeight.filter((r) => r.size === fsz);
      let row = bs != null ? rows.find((r) => r.bearing === bs) : undefined;
      // the bearing number given is not in the table for this flange size (or none is given): the standard bearing size of the flange size is used and the sales manager is asked to confirm
      if (!row && i.bearingSizeOv == null) {
        const std = STD_BEARING[fsz], sr = std != null ? rows.find((r) => r.bearing === std) : undefined;
        if (sr) {
          row = sr; bs = std; bsSrc = "rule";
          const have = rows.map((r) => r.bearing).join(", ");
          const why = bsAuto == null ? "No bearing number is given" : `Bearing number ${i.bearingNo.trim()} gives bearing size ${bsAuto}, which is not in the flange table for flange size ${fsz} (it has ${have})`;
          flags.push(`${why}. Using the standard bearing size ${std} for this size (${sr.raw ?? "NA"} kg raw). Ask the sales manager to confirm the bearing number.`);
          miss.push({ item: bsAuto == null ? "Bearing number (the flange uses the standard size for now)" : `Bearing number ${i.bearingNo.trim()}: size ${bsAuto} is not a flange table size for ${fsz}`, ask: "sales manager" });
        }
      }
      fwAuto = row ? row.raw : null;
    }
    fw = i.flangeWeightOv != null ? i.flangeWeightOv : fwAuto; fwSrc = i.flangeWeightOv != null ? "typed" : fwAuto != null ? "table" : null;
    fRate = i.flangeRateOv != null ? i.flangeRateOv : fMetal === "C.S" ? FLANGE_CS_RATE : CI;
    fc = ovn("flangeCost", fw != null && fRate != null ? fw * fRate : null);
  }
  const casting = pm === "Steel" ? hc : pm === "Cast iron" ? fc : null;

  // 3 shaft: only a roller with a hub (Steel pipe) has a shaft costed; a Cast iron pipe takes flanges and no shaft calculation is made
  const shaftOn = pm !== "Cast iron";
  let sod = i.shaftOd, sodSrc: Src | null = sod != null ? "enquiry" : null;
  // shaft OD from the bearing number: its last 2 digits x 6.5 (6218 gives 117, 23248K gives 312). A drawing or typed value always wins.
  if (sod == null && bn.length >= 2) { sod = 6.5 * +bn.slice(-2); sodSrc = "rule"; }
  // shaft length: typed / from the enquiry wins; else the journal steps of the drawing x 2 sides + the length inside the hub x 2 sides (300 mm each side under 500 mm dia, 500 mm from 500 mm dia)
  const jl = (i.journalLens ?? "").match(/\d+(?:\.\d+)?/g)?.map(Number).filter((x) => x > 0) ?? [];
  const jsum = jl.length ? jl.reduce((a, b) => a + b, 0) : null;
  const insideEach = i.insideEach != null ? i.insideEach : dia != null ? (dia >= SHAFT_BIG_ROLL ? SHAFT_INSIDE_BIG : SHAFT_INSIDE_SMALL) : null;
  const slnAuto = jsum != null && insideEach != null ? jsum * 2 + insideEach * 2 : null;
  const sln = i.shaftLen != null ? i.shaftLen : slnAuto;
  const slnSrc: Src | null = i.shaftLen != null ? "typed" : slnAuto != null ? "rule" : null;
  const swAuto = shaftOn && sod != null && sln != null ? (sod * sod * 3.14 * 7.8 * sln) / 4e6 : null;
  const sw = i.shaftWeightOv != null ? i.shaftWeightOv : swAuto;
  const swSrc: Src | null = i.shaftWeightOv != null ? "typed" : swAuto != null ? "rule" : null;
  // shaft metal rate by the shaft OD: below 220 mm Rs 80, 220 mm and above Rs 95 (a rate typed over it wins; with no shaft OD the metal table's rate is used)
  const sr = shaftOn ? (i.shaftRateOv != null ? i.shaftRateOv : sod != null ? (sod >= SHAFT_RATE_SPLIT ? SHAFT_RATE_FROM : SHAFT_RATE_BELOW) : sm ? rate(sm) : null) : null;
  const sc = shaftOn ? ovn("shaftCost", sw != null && sr != null ? sw * sr : null) : 0;

  // the shaft working, in plain lines (shown under the shaft boxes)
  const q = (v: number) => (Math.round(v * 100) / 100).toLocaleString("en-IN");
  const shaftWork: string[] = [];
  const shaftRows: [string, string, string][] = [];   // the same working as a table: step, how, result
  if (shaftOn) {
    if (jsum != null) {
      shaftRows.push(["Journals, one side (from the drawing)", jl.map(q).join(" + "), `${q(jsum)} mm`], ["Journals, both sides", `${q(jsum)} × 2`, `${q(jsum * 2)} mm`]);
      if (insideEach != null) shaftRows.push(["Shaft inside the hub, both sides", `${q(insideEach)} × 2${i.insideEach != null ? " (typed)" : `   (a roll under ${SHAFT_BIG_ROLL} mm dia takes ${SHAFT_INSIDE_SMALL} each side, ${SHAFT_BIG_ROLL} mm and above takes ${SHAFT_INSIDE_BIG}; this roll is ${q(dia as number)} mm)`}`, `${q(insideEach * 2)} mm`], ["Shaft length", `${q(jsum * 2)} + ${q(insideEach * 2)}${i.shaftLen != null ? `   (${q(i.shaftLen)} mm is typed, so that is used instead)` : ""}`, `${q(slnAuto as number)} mm`]);
    } else if (i.shaftLen != null) shaftRows.push(["Shaft length", "typed / from the enquiry", `${q(i.shaftLen)} mm`]);
    else shaftRows.push(["Shaft length", "journals both sides + inside the hub both sides: the drawing's journal steps are needed, or type the length", "NA"]);
    if (sod != null && sln != null) shaftRows.push(["Shaft weight", `${q(sod)}² × 3.14 × 7.8 × ${q(sln)} ÷ 4,000,000${i.shaftWeightOv != null ? " (typed)" : ""}`, sw != null ? `${q(sw)} kg` : "NA"]);
    if (sw != null && sr != null) shaftRows.push(["Shaft cost", `${q(sw)} kg × Rs ${q(sr)}/kg   (shaft OD under ${SHAFT_RATE_SPLIT} mm is Rs ${SHAFT_RATE_BELOW}, ${SHAFT_RATE_SPLIT} mm and above is Rs ${SHAFT_RATE_FROM}${i.shaftRateOv != null ? "; a rate is typed" : ""})`, `Rs ${q(sw * sr)}`]);
  }
  if (shaftOn) {
    if (jsum != null) {
      shaftWork.push(`Journals, one side (from the drawing): ${jl.map(q).join(" + ")} = ${q(jsum)} mm. Both sides: ${q(jsum)} × 2 = ${q(jsum * 2)} mm`);
      if (insideEach != null) {
        shaftWork.push(`Inside the hub: ${q(insideEach)} mm × 2 sides = ${q(insideEach * 2)} mm${i.insideEach != null ? " (typed)" : `   [rule: a roll under ${SHAFT_BIG_ROLL} mm dia takes ${SHAFT_INSIDE_SMALL} mm each side, ${SHAFT_BIG_ROLL} mm and above takes ${SHAFT_INSIDE_BIG} mm. This roll is ${q(dia as number)} mm]`}`);
        shaftWork.push(`Shaft length = ${q(jsum * 2)} + ${q(insideEach * 2)} = ${q(slnAuto as number)} mm`);
      } else shaftWork.push("Inside the hub: the finished dia is needed to know it (under 500 mm dia: 300 mm each side; 500 mm and above: 500 mm each side)");
      if (i.shaftLen != null) shaftWork.push(`A length of ${q(i.shaftLen)} mm is typed, so that is used instead`);
    } else if (i.shaftLen != null) shaftWork.push(`Shaft length: ${q(i.shaftLen)} mm (typed / from the enquiry)`);
    else shaftWork.push("Shaft length = journals, both sides + inside the hub, both sides. The drawing's journal steps are needed, or type the length.");
    if (sod != null && sln != null) shaftWork.push(`Shaft weight = ${q(sod)}² × 3.14 × 7.8 × ${q(sln)} ÷ 4,000,000 = ${sw != null ? q(sw) : "NA"} kg${i.shaftWeightOv != null ? " (typed)" : ""}`);
    if (sw != null && sr != null) shaftWork.push(`Shaft cost = ${q(sw)} kg × Rs ${q(sr)}/kg = Rs ${q(sw * sr)}   [rate: shaft OD under ${SHAFT_RATE_SPLIT} mm is Rs ${SHAFT_RATE_BELOW}, ${SHAFT_RATE_SPLIT} mm and above is Rs ${SHAFT_RATE_FROM}${i.shaftRateOv != null ? "; a rate is typed" : ""}]`);
  }

  // 4 margin
  const mg = i.marginPct;
  const mv = ovn("margin", pc != null && casting != null && sc != null && mg != null ? ((pc + casting + sc) * mg) / 100 : null);   // no shaft: sc is 0

  // 5 coating
  let cr: number | null = null, crSrc: Src | null = null;
  if (i.coatRate != null) { cr = i.coatRate; crSrc = "typed"; }
  else if (L) { const v = i.rateUse === "Min" ? L.min : L.std; if (v != null) { cr = v; crSrc = "card"; } }
  const cc = ovn("coatCost", dia != null && fl != null && cr != null ? (dia * fl * cr) / 100 : null);

  // 6 machining (up to 150 uses the 150 row)
  const mrowTable = dia != null ? nextUp(T.machining, dia <= 150 ? 150 : dia) : null;
  // a dia above the biggest size in the machining table takes the biggest size's cost (new costings); an older approved costing keeps its NA
  const machAbove = RV && dia != null && mrowTable == null && T.machining.length > 0;
  const mrow = mrowTable ?? (machAbove ? T.machining[T.machining.length - 1] : null);
  const mc = ovn("machCost", mrow ? mrow.cost : null);

  // 7 other
  const slc = i.sleeveCost ?? 0, ocv = i.otherAmount ?? 0;

  const parts: Part[] = [
    { key: "pipe", label: "Pipe", value: pc },
    { key: "casting", label: pm === "Cast iron" ? "Flange" : "Hub/Gudgeons", value: casting },
    ...(shaftOn ? [{ key: "shaft", label: "Shaft", value: sc }] : []),
    { key: "margin", label: "Value addition", value: mv },
    { key: "coating", label: "Coating", value: cc },
    { key: "machining", label: "Machining", value: mc },
  ];
  const allOk = parts.every((p) => p.value != null);
  // other charges are optional: a blank price adds nothing and never holds the total back
  const total = allOk ? parts.reduce((a, p) => a + (p.value as number), 0) + slc + ocv : null;

  // Missing (who to ask) and NA fields (shown red)
  if (!i.client.trim()) { miss.push({ item: "Client name", ask: "enquiry" }); na.push("client"); }
  if (!i.contact.trim()) { miss.push({ item: "Contact / city", ask: "enquiry" }); na.push("contact"); }
  if (!i.enquiryNo.trim()) { miss.push({ item: "Enquiry date", ask: "enquiry" }); na.push("enquiryNo"); }
  if (!i.salesManager.trim()) { miss.push({ item: "Sales manager", ask: "enquiry" }); na.push("salesManager"); }
  if (!i.drawingNo.trim()) { miss.push({ item: "Drawing no.", ask: "enquiry" }); na.push("drawingNo"); }
  if (!L) { miss.push({ item: "Roller line (rate card)", ask: "client / enquiry" }); na.push("line"); }
  if (!pm) { miss.push({ item: "Pipe metal (Steel or Cast iron) is not on the drawing", ask: "technical manager" }); na.push("pipeMetal"); }
  if (shaftOn && !sm && sod == null) { miss.push({ item: "Shaft metal (Steel or Cast iron) is not on the drawing", ask: "technical manager" }); na.push("shaftMetal"); }
  if (dia == null) { miss.push({ item: "Finished dia", ask: "client / enquiry" }); na.push("dia"); }
  if (fl == null) { miss.push({ item: "Face length", ask: "client / enquiry" }); na.push("fl"); }
  if (L && L.min == null && i.coatRate == null) { miss.push({ item: `Rate card Min / Std rate for ${L.roller} (Ask Mohit). Type a rate.`, ask: "Mohit" }); na.push("coatRate"); }
  if (L && !L.thickness && i.coatThk == null) { miss.push({ item: "Coating thickness for this roller", ask: "client / enquiry, else Mohit" }); na.push("coatThk"); }
  if (pm === "Cast iron") {
    if (!bn && i.bearingSizeOv == null && bsSrc !== "rule") miss.push({ item: "Bearing number (needed for the flange)", ask: "client / enquiry" });
    if (fsz == null) miss.push({ item: "Flange size: the pipe OD is above the flange table. Type the flange size or the flange weight.", ask: "Mohit" });
    else if (fw == null) miss.push({ item: `Flange weight is not in the table for flange size ${fsz}${bs != null ? ` and bearing size ${bs}` : ""}. Type the bearing size or the weight.`, ask: "sales manager / Mohit" });
  }
  if (pm === "Steel" && hw == null) miss.push({ item: "Hub/Gudgeons weight: the pipe OD is above the hub/gudgeons table. Type the weight.", ask: "Mohit" });
  if (!bn) na.push("bearingNo");
  if (i.bearingCentre == null) na.push("bearingCentre");
  if (i.bearingHouse == null) na.push("bearingHouse");
  if (!i.sleeve.trim()) na.push("sleeve");
  if (shaftOn && sod == null) { miss.push({ item: "Shaft OD (no bearing size and no drawing)", ask: "sales manager / technical manager" }); na.push("shaftOd"); }
  if (shaftOn && sln == null) { miss.push({ item: "Shaft length (type the journal steps from the drawing, or the length)", ask: "client / enquiry" }); na.push("shaftLen"); }
  if (od != null && pt == null) miss.push({ item: "Pipe thickness (no table range for this pipe OD)", ask: "Mohit / sales manager" });
  if (dia != null && dia > 1200 && OV.machCost == null && !machAbove) miss.push({ item: "Machining: dia above the table (1200)", ask: "Mohit" });
  if (od != null && od <= 0) miss.push({ item: "Pipe OD is zero or negative: check dia and coating thickness", ask: "client / enquiry" });
  if (mg == null) miss.push({ item: "Value addition %", ask: "Mohit" });

  return {
    line: L, coating: L ? L.coating : null, hardness: L ? L.hardness : null,
    coatThk: thk, coatThkSrc: thkSrc, od, finishedOd, odAllow, odSrc, ptRow, pt, ptSrc, ptNote, pipeLen: plen, quoteOd: qod, id, decided,
    pipeWeightSrc: pwSrc, hubWeightSrc: hwSrc, flangeSizeSrc: fszSrc, bearingSizeSrc: bsSrc, flangeWeightSrc: fwSrc, shaftWeightSrc: swSrc,
    pipeWeight: pw, pipeRate: pr, pipeCost: pc,
    hubRow: pm === "Steel" ? hubRow : null, hubWeight: hw, hubRate: hr, hubCost: hc,
    flangeMetal: pm === "Cast iron" ? fMetal : null, flangeRate: fRate, flangeSize: fsz, bearingSize: bs, flangeWeight: fw, flangeCost: fc,
    casting, castingLabel: pm === "Cast iron" ? "Flange" : "Hub",
    shaftLen: shaftOn ? sln : null, shaftLenSrc: shaftOn ? slnSrc : null, journalSum: shaftOn ? jsum : null, insideEachUsed: shaftOn ? insideEach : null, shaftWork, shaftRows,
    shaftOn, shaftOd: shaftOn ? sod : null, shaftOdSrc: shaftOn ? sodSrc : null, shaftWeight: sw, shaftRate: sr, shaftCost: shaftOn ? sc : null,
    marginPct: mg, margin: mv, coatRate: cr, coatRateSrc: crSrc, coatCost: cc,
    machRow: mrow, machAbove, machCost: mc, sleeveCost: slc, otherAmount: ocv,
    parts, total, na, missing: miss, conf, flags,
  };
}
