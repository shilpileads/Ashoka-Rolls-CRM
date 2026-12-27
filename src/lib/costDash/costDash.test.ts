// The six test cases of the build spec (section 9). Run: npx tsx --test src/lib/costDash/costDash.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { SEED_TABLES as T } from "./seed";
import { costNewRoll, upperEnd } from "./newRoll";
import { costJobWork } from "./jobWork";
import { matchLine, parseEnquiryText, jobOptionFrom } from "./parse";
import type { JobWorkInput, NewRollInput } from "./types";

const H = { client: "", contact: "", enquiryNo: "", salesManager: "", drawingNo: "" };
const NR: NewRollInput = {
  ...H, line: null, qty: null, dia: null, fl: null, coatThk: null, coatRate: null, rateUse: "Std",
  bearingNo: "", bearingCentre: null, bearingHouse: null, sleeve: "", pipeMetal: "", hubMetal: "", shaftMetal: "", shrinkHub: false, flanges: false,
  pipeThk: null, rawFinish: "", shaftOd: null, shaftLen: null, marginPct: 40, sleeveCost: null, otherWhat: "", otherAmount: null,
};
const JW: JobWorkInput = {
  ...H, line: null, qty: null, dia: null, fl: null, cambering: "", option: null, text: "",
  coatRate: null, coatUse: "Std", grindKey: null, grindRate: null, grindUse: "Std", repairKey: null, repairRate: null, repairUse: "Std", sides: null, otherRepair: null,
};
const r2 = (x: number | null) => (x == null ? null : Math.round(x * 100) / 100);
const lineOf = (roller: string, coating: string) => T.rateCard.findIndex((l) => l.roller === roller && l.coating === coating);

test("A. New Roller: Meenu Paper Mills, size press top roller 800 x 2450", () => {
  const text = "Meenu Paper Mills - Top Size Press Roller 800 x 2450";
  const line = matchLine(text, T);
  assert.equal(line, lineOf("Size Press Top Roll", "Ash Rock"));
  const base = { ...NR, line, dia: 800, fl: 2450 };
  const a = costNewRoll(base, T);
  assert.equal(a.coatThk, 20); assert.equal(a.coatRate, 8); assert.equal(a.hardness, "100° Shore A");
  // pipe OD = dia - 2 x coating + 30 mm machining allowance
  assert.equal(a.od, 790); assert.equal(a.finishedOd, 760); assert.equal(a.pt, 43.5); assert.equal(a.id, 703); assert.equal(r2(a.pipeWeight), 1948.54);
  // nothing else given: dia 800 and above is Cast iron by rule 4; total NA, Missing lists what is still needed
  assert.equal(a.decided.pipe, "Cast iron"); assert.equal(a.decided.rule, 4);
  assert.equal(a.total, null);
  const items = a.missing.map((m) => m.item).join(" | ");
  // a Cast iron pipe takes a flange: no shaft is asked for or costed
  for (const k of ["Shaft metal", "Shaft OD", "Shaft length"]) assert.ok(!items.includes(k), k);
  assert.ok(items.includes("Bearing number")); assert.equal(a.shaftOn, false); assert.equal(a.shaftCost, null);

  const st = costNewRoll({ ...base, pipeMetal: "Steel" }, T);
  // a Steel pipe gets no machining allowance: OD 760, thickness from the 760 row; hub in Cast iron at Rs 90/kg
  assert.equal(st.od, 760); assert.equal(st.odAllow, 0); assert.equal(st.pt, 42.5); assert.equal(r2(st.pipeCost), 173830.02); assert.equal(st.hubWeight, 1300); assert.equal(st.hubCost, 117000);
  assert.equal(st.coatCost, 156800); assert.equal(st.machCost, 55000);

  const ci = costNewRoll({ ...base, pipeMetal: "Cast iron" }, T);
  assert.equal(r2(ci.pipeCost), 224082.14); assert.equal(ci.pipeRate, 115);

  const full = costNewRoll({ ...base, pipeMetal: "Steel", shaftMetal: "Steel", shaftOd: 80, shaftLen: 3000, shaftRateOv: 95 }, T);   // Mohit's sheet used Rs 95: typed over the new by-diameter rule so the figures stay the same
  assert.equal(r2(full.shaftWeight), 117.56); assert.equal(r2(full.shaftCost), 11168.35); assert.equal(r2(full.margin), 120799.35);
  assert.equal(Math.round(full.total as number), 634598);
  // shaft metal rate by shaft OD: below 220 mm Rs 80, 220 mm and above Rs 95
  const sr = (od: number) => costNewRoll({ ...base, pipeMetal: "Steel", shaftMetal: "Steel", shaftOd: od, shaftLen: 3000 }, T).shaftRate;
  assert.equal(sr(80), 80); assert.equal(sr(219), 80); assert.equal(sr(220), 95); assert.equal(sr(300), 95);
});

test("B. New Roller: New Felt Roller with Ebonite coating, dia 235 x 2970", () => {
  const text = "New Felt Roll with Ebonite Coating, along with one pair of Bearing Housing & Bracket - Dia 235 x 2970mm FL";
  const p = parseEnquiryText(text, T);
  assert.equal(p.line, lineOf("Felt Roll", "Ash Nite"));
  assert.equal(p.otherWhat, "Bearing housing & bracket, 1 pair");
  const i: NewRollInput = { ...NR, line: p.line, dia: p.dia, fl: p.fl, otherWhat: p.otherWhat };
  const r = costNewRoll(i, T);
  assert.equal(r.coatThk, 10); assert.equal(r.coatRate, 1.5); assert.equal(r.od, 215); assert.equal(r.pt, 17);   // no pipe metal yet: no allowance
  assert.equal(r2(r.pipeWeight), 244.85);
  const s = costNewRoll({ ...i, pipeMetal: "Steel" }, T), c = costNewRoll({ ...i, pipeMetal: "Cast iron" }, T);
  assert.equal(r2(s.pipeCost), 23260.47); assert.equal(r2(c.pipeCost), 35920.35);   // Cast iron pipe: +30 mm on the OD, so a thicker table row
  assert.equal(s.hubWeight, 120); assert.equal(s.hubCost, 10800);
  assert.equal(r2(s.coatCost), 10469.25); assert.equal(s.machCost, 8000);
  // "Bearing housing & bracket" has no price: other charges are optional, so the total is still worked out
  const full = { ...i, pipeMetal: "Steel" as const, shaftMetal: "Steel" as const, shaftOd: 60, shaftLen: 3200 };
  const all = costNewRoll(full, T), priced = costNewRoll({ ...full, otherAmount: 5000 }, T);
  assert.notEqual(all.total, null);
  assert.equal(r2((priced.total as number) - (all.total as number)), 5000);
  assert.ok(!all.missing.some((m) => m.item.startsWith("Price of")));
});

test("C. Job Work: Meenu Paper Mills, re-coating + grinding, 800 x 2450, qty 2", () => {
  const p = parseEnquiryText("Meenu Paper Mills - Top Size Press Roller 800 x 2450 - re-coating and grinding - qty 2", T);
  const option = jobOptionFrom(p.recoat, p.grind, p.repair);
  assert.equal(option, 3);
  const r = costJobWork({ ...JW, line: p.line, dia: p.dia, fl: p.fl, qty: p.qty, option, text: "re-coating and grinding", cambering: "as drawing" }, T);
  assert.equal(r.coatCost, 156800); assert.equal(r.grindKey, "d500_1000"); assert.equal(r.grindRate, 0.6);
  assert.equal(r2(r.grindCost), 11760); assert.equal(r.total, 168560); assert.equal(r.totalQty, 337120);
});

test("D. Job Work: Top Size Press Roller, 600 x 3180, recoating", () => {
  const p = parseEnquiryText("Top Size Press Roller, Dia 600 x 3180 mm FL - recoating", T);
  const r = costJobWork({ ...JW, line: p.line, dia: p.dia, fl: p.fl, option: jobOptionFrom(p.recoat, p.grind, p.repair), text: "recoating" }, T);
  assert.equal(r.line?.roller, "Size Press Top Roll"); assert.equal(r.coatRate, 8); assert.equal(r.total, 152640);
  assert.ok(r.na.includes("cambering"));                                       // cambering stays red until given
  assert.equal(r.totalQty, null);                                              // no quantity: shown for one roller
});

test("E. Job Work: Bottom Size Press Roller, 600 x 3180, recoating (soft, or PU when chosen)", () => {
  const p = parseEnquiryText("Bottom Size Press Roller, Dia 600 x 3180 mm FL - recoating", T);
  assert.equal(T.rateCard[p.line as number].coating, "Ash Mate");
  const base = { ...JW, dia: p.dia, fl: p.fl, option: 0 as const, text: "recoating" };
  assert.equal(costJobWork({ ...base, line: p.line }, T).total, 152640);
  const pu = lineOf("Size Press Bottom Roll-PU", "PU Coating");
  assert.equal(costJobWork({ ...base, line: pu }, T).total, 572400);
});

test("F. Job Work: repair, shaft change both sides, felt roller 90 x 3000", () => {
  const text = "Felt roller 90 x 3000 mm - shaft change both sides";
  const p = parseEnquiryText(text, T);
  const option = jobOptionFrom(p.recoat, p.grind, p.repair);
  assert.equal(option, 2); assert.equal(p.sides, 2);
  const i = { ...JW, dia: p.dia, fl: p.fl, option, text, sides: p.sides };
  const r = costJobWork(i, T);
  assert.equal(r.repairKey, "change_50_100"); assert.equal(r.repairRate, 8000); assert.equal(r.total, 16000);
  assert.equal(costJobWork({ ...i, repairUse: "Min" }, T).total, 14000);
  // sides are never assumed
  assert.equal(costJobWork({ ...i, sides: null }, T).total, null);
});

test("G. a plain 'BDR roll' picks the BDR line of the rate card", () => {
  const i = matchLine("BDR Roll Bearing number 23248K new BDR roll dia 1200 fl 4250", T);
  assert.ok(i != null && T.rateCard[i].coating === "Ash Tech Press BD");
  assert.equal(T.rateCard[matchLine("Press Bottom Roll BDR", T) as number].roller, "Press Bottom Roll - BDR");
});

test("H. pipe OD 1150-1200 uses 60 mm pipe thickness", () => {
  const r = costNewRoll({ ...NR, line: lineOf("Press Top Roll - BDR", "Ash Tech Press BD"), dia: 1200, fl: 4250 }, T);
  assert.equal(r.pt, 60);
});

test("I. big rollers: Cast iron by rule, raw flange only, standard bearing size 68 for flange size 1200, everything can be typed over", () => {
  const bdr = lineOf("Press Top Roll - BDR", "Ash Tech Press BD");
  const b = { ...NR, line: bdr, dia: 1200, fl: 4250, bearingNo: "23248K", shaftMetal: "Steel" as const, shaftLen: 3000 };
  const r = costNewRoll(b, T);
  assert.equal(r.od, 1180); assert.equal(r.pt, 60); assert.equal(r.decided.pipe, "Cast iron"); assert.equal(r.decided.rule, 4);
  assert.equal(r.flangeSize, 1200); assert.equal(r.shaftOn, false); assert.ok(r.parts.every((p) => p.key !== "shaft"));
  // 23248K gives bearing size 48, which the 1200 row does not have: 68 is used (4000 kg raw) and the sales manager is asked
  assert.equal(r.bearingSize, 68); assert.equal(r.bearingSizeSrc, "rule"); assert.equal(r.flangeWeight, 4000); assert.equal(r.flangeCost, 460000);
  assert.equal(r.flags.length, 1); assert.ok(r.flags[0].includes("48") && r.flags[0].includes("sales manager"));
  // a bearing number that is in the table: no flag
  assert.notEqual(r.total, null);   // no shaft needed for the flange roller: the total is complete without it
  const ok = costNewRoll({ ...b, bearingNo: "23272" }, T);
  assert.equal(ok.bearingSize, 72); assert.equal(ok.flangeWeight, 4100); assert.equal(ok.flags.length, 0);
  // typed values win: bearing size, flange weight, pipe OD, pipe weight, machining allowance
  assert.equal(costNewRoll({ ...b, bearingSizeOv: 76 }, T).flangeWeight, 4300);
  assert.equal(costNewRoll({ ...b, flangeWeightOv: 4200 }, T).flangeCost, 4200 * 115);
  assert.equal(costNewRoll({ ...b, pipeOdOv: 1190 }, T).od, 1190);
  assert.equal(costNewRoll({ ...b, pipeWeightOv: 5000 }, T).pipeCost, 5000 * 115);
  assert.equal(costNewRoll({ ...b, odAllow: 20 }, T).od, 1170);
  // metal rates typed over the table: steel 95 -> 80 on a steel-pipe roller; flange rate too
  const stl = (o: Partial<NewRollInput>) => costNewRoll({ ...NR, line: lineOf("Felt Roll", "Ash Nite"), dia: 235, fl: 2970, pipeMetal: "Steel", shaftMetal: "Steel", shaftOd: 60, shaftLen: 3200, ...o }, T);
  assert.equal(r2(stl({ pipeRateOv: 80 }).pipeCost), r2((stl({}).pipeWeight as number) * 80));
  assert.equal(stl({ shaftRateOv: 80 }).shaftRate, 80); assert.equal(stl({ hubRateOv: 100 }).hubCost, 120 * 100);
  assert.equal(costNewRoll({ ...b, flangeRateOv: 100 }, T).flangeCost, 400000);
  // dia 1200-1500 is always Cast iron, below 800 nothing is assumed
  assert.equal(costNewRoll({ ...NR, dia: 1500, fl: 1000, coatThk: 20 }, T).decided.pipe, "Cast iron");
  assert.equal(costNewRoll({ ...NR, dia: 700, fl: 1000, coatThk: 20 }, T).decided.pipe, "");
});

test("J. every calculated box can be typed over (a typed value wins)", () => {
  const felt = lineOf("Felt Roll", "Ash Nite");
  const base = { ...NR, line: felt, dia: 235, fl: 2970, pipeMetal: "Steel" as const, shaftMetal: "Steel" as const, shaftOd: 60, shaftLen: 3200 };
  const t = costNewRoll({ ...base, ov: { pipeCost: 30000, hubCost: 2000, shaftCost: 3000, margin: 1000, coatCost: 5000, machCost: 9000 } }, T);
  assert.equal(t.total, 50000);
  assert.equal(costNewRoll({ ...base, ov: { pipeId: 150 } }, T).id, 150);
  const plain = costNewRoll(base, T);
  assert.equal(r2(costNewRoll({ ...base, ov: { pipeLength: 1000 } }, T).pipeWeight), r2((plain.pipeWeight as number) * 1000 / 2970));
  // a dia above the machining table is no longer a blocker once the cost is typed
  assert.equal(costNewRoll({ ...base, dia: 1300, ov: { machCost: 90000 } }, T).machCost, 90000);
  // job work
  const jb = costJobWork({ ...JW, line: lineOf("Size Press Top Roll", "Ash Rock"), dia: 600, fl: 3180, option: 0, text: "recoating", ov: { coatCost: 1234 } }, T);
  assert.equal(jb.total, 1234);
});

test("rules that must never bend", () => {
  // a typed value always wins; no pipe metal means no total; an Ask Mohit line has no rate until one is typed
  const lump = lineOf("Lump Breaker Roll", "Ash Softex");
  const r = costNewRoll({ ...NR, line: lump, dia: 500, fl: 1000 }, T);
  assert.equal(r.coatRate, null); assert.ok(r.na.includes("coatRate")); assert.equal(r.total, null);
  const typed = costNewRoll({ ...NR, line: lineOf("Felt Roll", "Ash Nite"), dia: 235, fl: 2970, coatRate: 2, coatThk: 12, pipeThk: 20 }, T);
  assert.equal(typed.coatRate, 2); assert.equal(typed.coatThk, 12); assert.equal(typed.pt, 20); assert.equal(typed.od, 211);
  // shaft OD = last 2 digits of the bearing number x 6.5; a typed value wins
  assert.equal(costNewRoll({ ...NR, bearingNo: "6218" }, T).shaftOd, 117);
  assert.equal(costNewRoll({ ...NR, bearingNo: "23248K" }, T).shaftOd, 312);
  assert.equal(costNewRoll({ ...NR, bearingNo: "23248K", shaftOd: 300 }, T).shaftOd, 300);
  // machining: up to 150 uses the 150 row, above 1200 has none
  assert.equal(costNewRoll({ ...NR, dia: 100 }, T).machCost, 5000);
  assert.equal(costNewRoll({ ...NR, dia: 1300 }, T).machCost, null);
});

test("coating thickness: higher end of the range unless given, however the range is written", () => {
  const line = T.rateCard.findIndex((x) => x.roller === "Felt Roll" && x.coating === "Ash Nite");
  // nothing given: higher end of the card range (8-10 gives 10)
  assert.equal(costNewRoll({ ...NR, line, dia: 200, fl: 2000 }, T).coatThk, 10);
  // a range written with units on the enquiry still takes the higher end, never the first number
  assert.equal(upperEnd("8-10 mm"), 10); assert.equal(upperEnd("8 - 10"), 10); assert.equal(upperEnd("25 mm"), 25); assert.equal(upperEnd(null), null);
  // a figure the enquiry / drawing / sales manager gave wins
  assert.equal(costNewRoll({ ...NR, line, dia: 200, fl: 2000, coatThk: 8 }, T).coatThk, 8);
});

test("K. Cast iron pipe rules (2026-11-19): minimum thickness by dia + 5 mm, pipe length + 70 mm", () => {
  const line = lineOf("Press Top Roll - BDR", "Ash Tech Press BD");
  const base = { ...NR, line, dia: 1200, fl: 4250, coatThk: 25, pipeMetal: "Cast iron" as const };
  const old = costNewRoll(base, T);                       // a costing without the rules keeps its old working
  assert.equal(old.pt, 60); assert.equal(old.pipeLen, 4250);
  const a = costNewRoll({ ...base, rulesV: 1 }, T);
  assert.equal(a.pt, 95); assert.equal(a.pipeLen, 4320);   // table 60, minimum 90, +5 = 95 ; 4250 + 70
  assert.equal(costNewRoll({ ...base, rulesV: 1, dia: 1000, coatThk: 20 }, T).pt, 85);   // minimum 80 + 5
  assert.equal(costNewRoll({ ...base, rulesV: 1, dia: 1500, coatThk: 25 }, T).pt, 125);  // above the table: minimum 120 + 5
  assert.equal(costNewRoll({ ...base, rulesV: 1, pipeThk: 70 }, T).pt, 70);             // given / typed: used as it is
  assert.equal(costNewRoll({ ...base, rulesV: 1, ov: { pipeLength: 4000 } }, T).pipeLen, 4000);
  // a Steel pipe gets the 70 mm but no thickness rule
  const st = costNewRoll({ ...base, rulesV: 1, dia: 600, pipeMetal: "Steel" as const }, T);
  assert.equal(st.pipeLen, 4320); assert.equal(st.ptNote, null);
  // the pipe OD the quotation prints: the costing's pipe OD plus 15 mm for any pipe (older rules keep the finished OD)
  assert.equal(a.od, 1180); assert.equal(a.quoteOd, 1195);
  assert.equal(st.quoteOd, (st.od as number) + 15); assert.equal(old.quoteOd, old.finishedOd);   // Steel too; a costing made before these rules keeps the finished OD
  assert.equal(costNewRoll({ ...base, rulesV: 1, ov: { quoteOd: 1100 } }, T).quoteOd, 1100);
});

test("L. the flange is C.S at Rs 100 per kg (new costings); an older costing keeps the Cast iron rate", () => {
  const line = lineOf("Press Top Roll - BDR", "Ash Tech Press BD");
  const base = { ...NR, line, dia: 1200, fl: 4250, coatThk: 25, pipeMetal: "Cast iron" as const, bearingNo: "23268" };
  assert.equal(costNewRoll({ ...base, rulesV: 1 }, T).flangeRate, 100);
  assert.equal(costNewRoll(base, T).flangeRate, 115);
  assert.equal(costNewRoll({ ...base, rulesV: 1, flangeRateOv: 120 }, T).flangeRate, 120);
});

test("M. a dia above the machining table takes the largest size's cost (new costings only)", () => {
  const line = lineOf("Press Top Roll - BDR", "Ash Tech Press BD");
  const base = { ...NR, line, dia: 1500, fl: 4450, coatThk: 25, pipeMetal: "Cast iron" as const };
  const top = T.machining[T.machining.length - 1];
  assert.equal(costNewRoll({ ...base, rulesV: 1 }, T).machCost, top.cost);
  assert.equal(costNewRoll({ ...base, rulesV: 1 }, T).machAbove, true);
  assert.equal(costNewRoll(base, T).machCost, null);                 // an older costing keeps its NA
  assert.equal(costNewRoll({ ...base, dia: 1000, rulesV: 1 }, T).machAbove, false);
});

test("N. flange size is the table size NEAREST to the pipe OD (2026-11-26): 1230 takes 1200, not 1400; the flange metal can be picked", () => {
  const base = { ...NR, dia: 1250, fl: 4100, coatThk: 25, pipeMetal: "Cast iron" as const, bearingNo: "23276K", rulesV: 2 };
  const a = costNewRoll({ ...base, pipeOdOv: 1230 }, T);
  assert.equal(a.flangeSize, 1200); assert.equal(a.flangeWeight, 4300); assert.equal(a.flangeRate, 100); assert.equal(a.flangeMetal, "C.S");
  assert.equal(costNewRoll({ ...base, pipeOdOv: 1330 }, T).flangeSize, 1400);
  assert.equal(costNewRoll({ ...base, pipeOdOv: 1300 }, T).flangeSize, 1400);          // exactly midway: the larger, with a note to confirm
  assert.equal(costNewRoll({ ...base, pipeOdOv: 1700 }, T).flangeSize, null);          // above the table: typed by hand
  assert.equal(costNewRoll({ ...base, pipeOdOv: 1230, rulesV: 1 }, T).flangeSize, 1400); // an older approved costing keeps the way it was worked out
  const ci = costNewRoll({ ...base, pipeOdOv: 1230, flangeMetal: "Cast iron" as const }, T);
  assert.equal(ci.flangeMetal, "Cast iron"); assert.equal(ci.flangeRate, 115);
});

test("Shaft length is worked out from the journal steps (dryer screen roll 290 x 4360, steps 45+87+70+49)", () => {
  const base = { ...NR, line: lineOf("Felt Roll", "Ash Nite"), dia: 290, fl: 4360, pipeMetal: "Steel" as const, shaftMetal: "Steel" as const, shaftOd: 130 };
  const a = costNewRoll({ ...base, journalLens: "45+87+70+49" }, T);
  assert.equal(a.journalSum, 251); assert.equal(a.insideEachUsed, 300); assert.equal(a.shaftLen, 502 + 600); assert.equal(a.shaftLenSrc, "rule");
  assert.ok(a.shaftWork.some((l) => l.includes("251")) && a.shaftWork.some((l) => l.includes("1,102")));
  assert.equal(r2(a.shaftWeight), r2((130 * 130 * 3.14 * 7.8 * 1102) / 4e6));
  assert.equal(costNewRoll({ ...base, journalLens: "45+87+70+49", dia: 500 }, T).shaftLen, 502 + 1000);        // 500 mm dia and above: 500 mm each side
  assert.equal(costNewRoll({ ...base, journalLens: "45+87+70+49", shaftLen: 1500 }, T).shaftLen, 1500);        // a typed length always wins
  assert.equal(costNewRoll({ ...base, journalLens: "45+87+70+49", insideEach: 500 }, T).shaftLen, 1502);       // the length inside the hub can be typed
  assert.equal(costNewRoll(base, T).shaftLen, null);                                                              // nothing to work it from: NA
});

test("A press felt roll is the Felt Roll of the Press section, not a press roll", () => {
  const k = matchLine("Press Felt Roll Journal dia 85/107/130 mm; lock nut KM 17, lock washer MB 17", T);
  assert.equal(k, lineOf("Felt Roll", "Ash Nite"));
  assert.equal(T.rateCard[k as number].section, "Press");
  assert.equal(matchLine("Press Top Roll - Plain", T), lineOf("Press Top Roll - Plain", "Ash Rock"));
  assert.equal(matchLine("Dryer Screen Roll", T) != null, true);
});

test("Metals are decided by the roller type and size, with the reason (rules 4-6)", () => {
  const felt = costNewRoll({ ...NR, line: lineOf("Felt Roll", "Ash Nite"), dia: 290, fl: 4515 }, T);
  assert.equal(felt.decided.pipe, "Steel"); assert.equal(felt.decided.shaft, "Steel"); assert.equal(felt.decided.rule, 6); assert.ok(/290/.test(felt.decided.why));
  const press = costNewRoll({ ...NR, line: lineOf("Press Top Roll - Plain", "Ash Rock"), dia: 600, fl: 3000 }, T);
  assert.equal(press.decided.pipe, "Cast iron"); assert.equal(press.decided.rule, 6);
  assert.equal(costNewRoll({ ...NR, line: lineOf("Felt Roll", "Ash Nite"), dia: 900, fl: 3000 }, T).decided.rule, 4);
  assert.equal(costNewRoll({ ...NR, line: lineOf("Felt Roll", "Ash Nite"), dia: 290, fl: 3000, pipeThk: 70 }, T).decided.pipe, "Cast iron");
  assert.equal(costNewRoll({ ...NR, line: lineOf("Felt Roll", "Ash Nite"), dia: 290, fl: 3000, pipeMetal: "Cast iron" }, T).decided.rule, 1);   // by hand always wins
  assert.equal(costNewRoll({ ...NR, dia: 290, fl: 3000 }, T).decided.pipe, "");                                                                // no roller known: not guessed
});
