// The costing rules for a new roll, in one place: the numbers, the decisions, and the working. Pure functions, used by the quotation costing sheet and the rules page.
import { PI, STEEL_DENSITY, n, newRollCost, type NewRollCost, type NewRollInput } from "./costing";

export const RULES = {
  steelRate: 95,        // Rs per kg, hub of a steel roll
  castIronRate: 115,    // Rs per kg, flange / casting of a cast iron roll
  castIronAboveThk: 60, // shell thickness above this (mm) usually means cast iron
  coatAllowEach: 20,    // mm of coating allowed on each side; the pipe is this much smaller than the finished roll on each side
  shaftExtra: 20,       // mm added to the shaft diameter read from the drawing
  bigRollDia: 500,      // finished dia (mm) from which the longer inside-the-hub length applies
  insideBig: 500,       // mm of shaft inside the hub, each side, rolls of 500 mm and above
  insideSmall: 300,     // mm of shaft inside the hub, each side, rolls below 500 mm
  margin: 40,
  defaultThk: 55,       // mm wall thickness taken when the client has not given one (above 40 mm is recommended for this size of pipe)
};

/** Hub weight (kg) by pipe diameter (mm), from Mohit's hub sheet. Between two sizes the weight is worked out in proportion. */
export const HUB_TABLE: [number, number][] = [[223, 60], [273, 120], [323, 220], [348, 250], [356, 260], [406, 400], [508, 700], [560, 800], [610, 1000], [760, 1300], [800, 1500], [910, 1800], [1200, 3000]];

/** Flange weights (kg) from Mohit's flange sheet, by roller diameter and bearing: [roller dia, bearing code (the last two digits of 232xx), raw weight, finished weight, note]. */
export const FLANGE_TABLE: [number, number, number, number | null, string?][] = [
  [800, 44, 2200, 1700], [800, 48, 2200, 1700], [800, 52, 2400, 2000], [800, 56, 2700, 2000],
  [950, 48, 2200, 1600],
  [1000, 44, 2700, 2200, "32 bolts of 27 mm (sheet also notes 200)"], [1000, 48, 2700, 2000], [1000, 52, 3000, 2200], [1000, 56, 3000, 2200], [1000, 62, 3200, 2500], [1000, 68, 3600, null], [1000, 72, 3700, null],
  [1200, 64, 3800, null], [1200, 68, 4000, null], [1200, 72, 4100, 3200], [1200, 76, 4300, 3400], [1200, 84, 4700, 3500],
  [1400, 68, 5200, null], [1400, 72, 5400, null], [1400, 76, 6000, null], [1400, 84, 6000, 5000, "42 bolts of 30 mm (sheet also notes 250)"],
  [1500, 68, 6300, 5000], [1500, 72, 6300, 5000], [1500, 76, 7300, 5500], [1500, 84, 7500, 5500], [1500, 92, 8800, null], [1500, 96, 9300, 6000],
  [1600, 96, 10000, 7000, "sheet notes: vishwanath 8500"],
];

/** The flange weight for this roller diameter and bearing. A roller between two sizes on the sheet takes the next size up. The raw (casting) weight is what is bought. */
export function flangeFor(dia: number, bearingNo: string): { kg: number; how: string; note?: string } | null {
  if (!(dia > 0)) return null;
  const sizes = [...new Set(FLANGE_TABLE.map((r) => r[0]))];
  const size = sizes.find((x) => x >= dia);
  if (!size) return null;
  const code = /\b232(\d{2})\b/.exec(bearingNo)?.[1];
  const rows = FLANGE_TABLE.filter((r) => r[0] === size);
  if (!code) return { kg: 0, how: `roller ${dia} mm → the ${size} mm part of the sheet; bearing number not known, so type the weight (bearings there: ${rows.map((r) => "232" + r[1]).join(", ")})` };
  const hit = rows.find((r) => r[1] === Number(code));
  if (!hit) return { kg: 0, how: `roller ${dia} mm → the ${size} mm part of the sheet has no bearing 232${code} (it has ${rows.map((r) => "232" + r[1]).join(", ")}): type the weight` };
  return { kg: hit[2], how: `roller ${dia} mm → ${size} mm on the sheet, bearing 232${code}: raw weight ${hit[2].toLocaleString("en-IN")} kg${hit[3] ? ` (finished ${hit[3].toLocaleString("en-IN")} kg)` : ""}`, note: hit[4] };
}

export function hubFromTable(pipeDia: number, t: [number, number][] = HUB_TABLE): { kg: number; how: string } | null {
  if (!(pipeDia > 0) || !t.length) return null;
  if (pipeDia < t[0][0] || pipeDia > t[t.length - 1][0]) return null;
  const hit = t.find(([d]) => d === pipeDia);
  if (hit) return { kg: hit[1], how: `the sheet gives ${hit[1]} kg for ${hit[0]} mm` };
  const i = t.findIndex(([d]) => d > pipeDia);
  const [d1, w1] = t[i - 1], [d2, w2] = t[i];
  const kg = w1 + ((pipeDia - d1) * (w2 - w1)) / (d2 - d1);
  return { kg: Math.round(kg), how: `between ${d1} mm (${w1} kg) and ${d2} mm (${w2} kg) on the sheet, in proportion` };
}

/** Machining charge (Rs) by roller diameter (mm), from Mohit's machining sheet. A roller between two sizes takes the next size up. */
export const MACHINING_TABLE: [number, number][] = [[150, 5000], [219, 7000], [290, 8000], [340, 9000], [370, 10000], [425, 15000], [510, 35000], [560, 35000], [610, 45000], [760, 55000], [800, 55000], [910, 60000], [1200, 80000]];

export function machiningFor(dia: number): { amt: number; how: string } | null {
  if (!(dia > 0) || dia > MACHINING_TABLE[MACHINING_TABLE.length - 1][0]) return null;
  const [d, amt] = MACHINING_TABLE.find(([x]) => x >= dia)!;
  return { amt, how: d === dia ? `the sheet gives ₹${amt.toLocaleString("en-IN")} for ${d} mm` : `${dia} mm falls under ${d} mm on the sheet: ₹${amt.toLocaleString("en-IN")}` };
}

export type Material = "steel" | "ci";
const PRESS_LIKE = /press|touch|size|bdr/i;

/** Steel or cast iron, with the reasons, from what we know of the roll. A person can always overrule it. */
export function guessMaterial(o: { thk: number; roller: string; construction: string; shellMat?: string }): { material: Material; why: string[] } {
  const why: string[] = [];
  const c = o.construction.toLowerCase();
  const flange = /flange|bolt/.test(c), hub = /hub|gudgeon|plate|shrink/.test(c);
  const thick = o.thk > RULES.castIronAboveThk, press = PRESS_LIKE.test(o.roller);
  const sm = (o.shellMat ?? "").toLowerCase();
  const smCI = /cast|grey|gray|\bgg\b|\bci\b/.test(sm), smSteel = /\bm\.?s\.?\b|mild|seamless|steel|pipe/.test(sm);
  let ci = false;
  if (!flange && !hub && smSteel && !smCI) { ci = false; why.push(`The drawing gives the shell as ${o.shellMat}: steel`); }
  else if (!flange && !hub && smCI) { ci = true; why.push(`The drawing gives the shell as ${o.shellMat}: cast iron`); }
  else if (flange) { ci = true; why.push("The drawing shows flanges and bolts: cast iron, bolted"); }
  else if (hub) { ci = false; why.push("The drawing shows a hub (gudgeon / plate), shrink-fitted: steel"); }
  else if (press) { ci = true; why.push("Press, size press and touch rolls are cast iron, with flanges, bolted"); if (o.thk > 0 && !thick) why.push(`Shell thickness ${o.thk} mm is not above ${RULES.castIronAboveThk} mm, but the roll type decides`); }
  else if (thick) { ci = true; why.push(`Shell thickness ${o.thk} mm is above ${RULES.castIronAboveThk} mm: usually cast iron`); why.push("Cast iron rolls are usually press, size press or touch rolls only: please check"); }
  else if (o.roller.trim()) why.push("Not a press, size press or touch roll: steel, with a shrink-fitted hub");
  else why.push("Roll type not known yet: taken as steel");
  return { material: ci ? "ci" : "steel", why };
}

export interface Criterion { short?: string; text: string; note?: string; state: "yes" | "no" | "unknown"; leans: "flange" | "hub" }

/** Every test behind the hub / flange suggestion, each ticked (yes), crossed (no) or not known, with the verdict. */
export function materialCriteria(o: { thk: number; roller: string; drawConstr: string; shellMat?: string }): { list: Criterion[]; suggest: Material; decided: boolean; why: string } {
  const c = o.drawConstr.toLowerCase();
  const flange = /flange|bolt/.test(c), hub = /hub|gudgeon|plate|shrink/.test(c);
  const known = !!o.roller.trim();
  const sm = (o.shellMat ?? "").toLowerCase();
  const smCI = /cast|grey|gray|\bgg\b|\bci\b/.test(sm), smSteel = /\bm\.?s\.?\b|mild|seamless|steel|pipe/.test(sm);
  // in the order they are weighed: what the drawing shows beats the pipe material, which beats the roll type, which beats the thickness
  const list: Criterion[] = [
    { short: "Flanges & bolts on drawing", text: "Does the drawing show flanges and bolts?", note: flange ? "bolted flanges: cast iron" : "", state: flange ? "yes" : hub ? "no" : "unknown", leans: "flange" },
    { short: "Hub shrink-fitted on drawing", text: "Does the drawing show a hub (gudgeon / plate), shrink-fitted?", note: hub ? "shrink-fitted hub: steel" : "", state: hub ? "yes" : flange ? "no" : "unknown", leans: "hub" },
    { short: "Pipe is cast iron", text: "Is the pipe material cast iron?", note: o.shellMat ? `drawing says: ${o.shellMat}` : "", state: !o.shellMat ? "unknown" : smCI ? "yes" : smSteel ? "no" : "unknown", leans: "flange" },
    { short: "Pipe is steel (M.S.)", text: "Is the pipe material steel (M.S.)?", note: o.shellMat ? `drawing says: ${o.shellMat}` : "", state: !o.shellMat ? "unknown" : smSteel && !smCI ? "yes" : smCI ? "no" : "unknown", leans: "hub" },
    { short: "Press / size press / touch roll", text: "Is it a press, size press or touch roll?", note: known ? o.roller : "", state: !known ? "unknown" : PRESS_LIKE.test(o.roller) ? "yes" : "no", leans: "flange" },
    { short: `Wall above ${RULES.castIronAboveThk} mm`, text: `Is the pipe wall thickness above ${RULES.castIronAboveThk} mm?`, note: o.thk > 0 ? `${o.thk} mm` : "", state: o.thk > 0 ? (o.thk > RULES.castIronAboveThk ? "yes" : "no") : "unknown", leans: "flange" },
  ];
  const g = guessMaterial({ thk: o.thk, roller: o.roller, construction: o.drawConstr, shellMat: o.shellMat });
  // nothing is picked until at least one check has an answer (the roller, the pipe material, the drawing or the wall)
  const decided = list.some((x) => x.state !== "unknown");
  return { list, suggest: g.material, decided, why: `${g.material === "ci" ? "Cast iron · flange, bolted" : "Steel · hub (gudgeon / plate), shrink-fitted"}: ${g.why[0]}` };
}

/** Coating allowed on each side: the thickness the client gave when it is one plain number ("25", "25 mm"); otherwise the standard rule (a range such as "8-10" is not guessed). */
export const coatAllowFor = (thk?: string): number => { const m = /^\s*(\d+(?:\.\d+)?)\s*(?:mm)?\s*$/i.exec(thk ?? ""); return m && Number(m[1]) > 0 ? Number(m[1]) : RULES.coatAllowEach; };

/** "218+261+150" or "218, 261, 150" -> the numbers. */
export const parseLens = (s: string): number[] => (s.match(/\d+(?:\.\d+)?/g) ?? []).map(Number).filter((x) => x > 0);

/** The value a roll-form box takes when it is left empty, by the same rules as its working line; null when it cannot be worked out yet. */
export function fieldValue(k: string, v: Record<string, string>): number | null {
  const dia = n(v.dia), fl = n(v.fl), lens = parseLens(v.journal_lens ?? ""), sum = lens.reduce((a, b) => a + b, 0);
  const pipeOd = dia > 0 ? dia - 2 * coatAllowFor(v.coating_thickness) : 0, thk = n(v.shell_thk) || RULES.defaultThk;
  const inside = dia >= RULES.bigRollDia ? RULES.insideBig : RULES.insideSmall;
  if (k === "shell_od") return pipeOd > 0 ? pipeOd : null;
  if (k === "shell_thk") return RULES.defaultThk;
  if (k === "id_mm") { const od = n(v.shell_od) > 0 && n(v.shell_od) !== dia && n(v.shell_od) !== dia - 2 * RULES.coatAllowEach ? n(v.shell_od) : pipeOd; return od > 0 ? Math.max(0, od - 2 * thk) : null; }
  if (k === "oal") return sum > 0 && fl > 0 ? fl + 2 * sum : null;
  if (k === "shaft_len") return sum > 0 && dia > 0 ? sum * 2 + inside * 2 : null;
  return null;
}

/** The working behind a roll-form box that is worked out from other boxes, with the real numbers; null when there is nothing to show yet. */
export function fieldCalc(k: string, v: Record<string, string>): string | null {
  const dia = n(v.dia), fl = n(v.fl), thkTyped = n(v.shell_thk);
  const lens = parseLens(v.journal_lens ?? ""), sum = lens.reduce((a, b) => a + b, 0);
  const odTyped = n(v.shell_od), allow = coatAllowFor(v.coating_thickness), auto = dia - 2 * allow;
  const pipeOd = odTyped > 0 && odTyped !== dia && odTyped !== dia - 2 * RULES.coatAllowEach ? odTyped : dia > 0 ? auto : 0;
  const thk = thkTyped || RULES.defaultThk;
  const inside = dia >= RULES.bigRollDia ? RULES.insideBig : RULES.insideSmall;
  if (k === "oal" && sum > 0 && fl > 0) {
    const calc = fl + 2 * sum, given = n(v.oal);
    const base = `${fl} face + 2 × (${lens.join(" + ")} = ${sum}) = ${calc} mm`;
    return given > 0 && given !== calc ? `The client gives ${given} mm. The journal steps on the drawing give ${base}, which is ${Math.abs(given - calc)} mm ${given > calc ? "less" : "more"}. The ends may not be equal (a shaft extension beyond the journal steps): check the drawing.` : base;
  }
  if (k === "journal_lens" && sum > 0) return `${lens.join(" + ")} = ${sum} mm one side, × 2 = ${sum * 2} mm both sides`;
  if (k === "shell_od" && dia > 0) return `${dia} roller dia − 2 × ${allow} coating allowance = ${auto} mm${odTyped === dia ? " (the box still holds the roller dia: the costing ignores it and uses this)" : odTyped > 0 && odTyped === dia - 2 * RULES.coatAllowEach && odTyped !== auto ? ` (the box holds ${odTyped}, worked out earlier with 20 mm: the costing uses ${auto})` : odTyped > 0 && odTyped !== auto ? ` (the box says ${odTyped}: the costing uses the box)` : ""}`;
  if (k === "id_mm" && pipeOd > 0) return `${pipeOd} pipe dia − 2 × ${thk} wall = ${Math.max(0, pipeOd - 2 * thk)} mm${thkTyped ? "" : " (wall assumed)"}`;
  if (k === "shaft_od" && n(v.shaft_od) > 0) return `${n(v.shaft_od)} + ${RULES.shaftExtra} extra = ${n(v.shaft_od) + RULES.shaftExtra} mm used in the costing`;
  if (k === "shaft_len" && sum > 0 && dia > 0) return `${sum} × 2 + ${inside} × 2 inside the hub (${dia >= RULES.bigRollDia ? `roll is ${RULES.bigRollDia} mm or more` : `roll is under ${RULES.bigRollDia} mm`}) = ${sum * 2 + inside * 2} mm`;
  return null;
}

type V = Record<string, string | undefined>;

export interface Derived {
  finished: number; face: number; thk: number; thkAssumed: boolean; pipeId: number; roller: string;
  material: Material; materialAuto: boolean; materialWhy: string[]; construction: string;
  allowEach: number; pipeOd: number; pipeOdAuto: boolean; pipeLen: number; pipeRate: number; pipeRateTyped: boolean;
  hubKg: number; hubHow: string; hubKgTyped: boolean; hubRate: number; hubRateHow: string;
  shaftDrawing: number; shaftExtra: number; shaftDia: number;
  machining: number; machiningHow: string; machiningTyped: boolean;
  lens: number[]; lensSum: number; lensBoth: number; insideEach: number; insideBoth: number; shaftLen: number; shaftLenHow: "journals" | "typed" | "none"; shaftRate: number;
}

/** Everything the sheet needs, worked out from what is typed. Typed values win over the rules. */
export function derive(v: V): Derived {
  const finished = n(v.dia), face = n(v.fl), thkTyped = n(v.thk), thk = thkTyped || RULES.defaultThk, roller = v.roller ?? "", construction = v.constr ?? "";
  const guess = guessMaterial({ thk: thkTyped, roller, construction, shellMat: v.shellMat });
  const typedMat = v.material === "steel" || v.material === "ci" ? (v.material as Material) : null;
  const material = typedMat ?? guess.material;
  const allowEach = v.coatAllow !== undefined && v.coatAllow !== "" ? n(v.coatAllow) : coatAllowFor(v.coatThk);
  const auto = finished > 0 ? Math.max(0, finished - 2 * allowEach) : 0;
  // a pipe size equal to the finished size is the finished size read from the drawing, not the pipe
  const typedOd = n(v.od);
  // a size equal to what the standard 20 mm rule gives was worked out earlier and saved, not typed: it is worked out again with the client's coating
  const savedAuto = typedOd > 0 && typedOd === finished - 2 * RULES.coatAllowEach;
  const pipeOdAuto = !(typedOd > 0 && typedOd !== finished && !savedAuto);
  const pipeOd = pipeOdAuto ? auto : typedOd;
  const fl = material === "ci" ? flangeFor(finished, v.bearingNo ?? "") : null;
  const tbl = material === "ci" ? (fl && fl.kg ? fl : null) : hubFromTable(pipeOd);
  const hubKgTyped = n(v.castingKg) > 0;
  const hubKg = hubKgTyped ? n(v.castingKg) : tbl?.kg ?? 0;
  const hubHow = hubKgTyped ? "typed" : tbl ? tbl.how : material === "ci" ? (fl?.how ?? "needs the roller dia") : pipeOd > 0 ? `${pipeOd} mm is outside the sheet (223 to 1200 mm): type the weight` : "needs the pipe size";
  const rateTyped = n(v.castingRate) > 0;
  const hubRate = rateTyped ? n(v.castingRate) : material === "ci" ? RULES.castIronRate : RULES.steelRate;
  const hubRateHow = rateTyped ? "typed" : material === "ci" ? `cast iron rate ₹${RULES.castIronRate} per kg` : `steel rate ₹${RULES.steelRate} per kg`;
  const shaftDrawing = n(v.shaftDia), shaftExtra = v.shaftTol !== undefined && v.shaftTol !== "" ? n(v.shaftTol) : RULES.shaftExtra;
  const shaftDia = shaftDrawing > 0 ? shaftDrawing + shaftExtra : 0;
  const lens = parseLens(v.jLens ?? ""), lensSum = lens.reduce((a, b) => a + b, 0);
  const insideEach = finished >= RULES.bigRollDia ? RULES.insideBig : finished > 0 ? RULES.insideSmall : 0;
  const lensBoth = lensSum * 2, insideBoth = insideEach * 2;
  const typedMach = n(v.machining) > 0;
  const mt = machiningFor(finished);
  const machining = typedMach ? n(v.machining) : mt?.amt ?? 0;
  const machiningHow = typedMach ? "typed" : mt ? mt.how : finished > 0 ? `${finished} mm is outside the machining sheet (up to 1200 mm): type it` : "needs the finished dia";
  const typedLen = n(v.shaftLen);
  const shaftLen = lensSum > 0 ? lensBoth + insideBoth : typedLen;
  return {
    finished, face, thk, thkAssumed: !thkTyped, pipeId: Math.max(0, pipeOd - 2 * thk), roller, material, materialAuto: !typedMat, materialWhy: guess.why, construction, allowEach, pipeOd, pipeOdAuto, pipeLen: n(v.pipeLen) || face, pipeRate: n(v.pipeRate) || (material === "ci" ? RULES.castIronRate : RULES.steelRate), pipeRateTyped: n(v.pipeRate) > 0,
    hubKg, hubHow, hubKgTyped, hubRate, hubRateHow, machining, machiningHow, machiningTyped: typedMach, shaftDrawing, shaftExtra, shaftDia, lens, lensSum, lensBoth, insideEach, insideBoth, shaftLen,
    shaftLenHow: lensSum > 0 ? "journals" : typedLen > 0 ? "typed" : "none", shaftRate: n(v.shaftRate),
  };
}

/** The price of one roll from the sheet's values. */
export function sheetCost(v: V, coatRate: number): { d: Derived; input: NewRollInput; cost: NewRollCost } {
  const d = derive(v);
  const input: NewRollInput = {
    pipeOd: d.pipeOd, pipeThk: d.thk, pipeLen: d.pipeLen, pipeRate: d.pipeRate, castingKg: d.hubKg, castingRate: d.hubRate,
    shaftDia: d.shaftDia, shaftLen: d.shaftLen, shaftRate: d.shaftRate, coatDia: d.finished, coatFl: d.face, coatRate,
    machining: d.machining, sub1: n(v.sub1), sub2: n(v.sub2), sub3: n(v.sub3), sub4: n(v.sub4), marginPct: n(v.marginPct),
  };
  return { d, input, cost: newRollCost(input) };
}

/** The rules in plain, numbered points, in the order the costing is worked. Shown on the rules page and inside the costing sheet. */
export const RULE_POINTS: { title: string; points: string[] }[] = [
  { title: "1. Steel or cast iron", points: [
    "Press, size press and touch rolls are cast iron, with flanges, bolted. Every other roll is steel, with a shrink-fitted hub.",
    `Shell thickness above ${RULES.castIronAboveThk} mm is also a sign of cast iron.`,
    "Cast iron rolls have flanges and are bolted. Steel rolls have a hub (also called gudgeon or plate), shrink-fitted, not bolted.",
        "The drawing is read for flanges / bolts / hub, and the sheet suggests steel or cast iron. You can change it.",
    `The rate follows the material: steel ₹${RULES.steelRate} per kg, cast iron ₹${RULES.castIronRate} per kg. It is used for the pipe and for the hub or flange; you can type another rate in any box.`,
  ] },
  { title: "2. Pipe / shell", points: [
    `Pipe diameter (OD) = roller diameter − 2 × ${RULES.coatAllowEach} mm coating allowance (${2 * RULES.coatAllowEach} mm in all). If the client gives the coating thickness, that is the allowance on each side; if not, ${RULES.coatAllowEach} mm.`,
    "The roller diameter on the drawing already includes the coating, so it is never used as the pipe diameter.",
    "Pipe ID = pipe OD − 2 × wall thickness. Weight (kg) = 3.14 ÷ 4 × (OD² − ID²) × length × 7.8 ÷ 1,000,000, the same as Mohit's (OD − wall) × wall × 3.14 × 7.8 × length ÷ 1,000,000. Length is the face length.",
    "Amount = weight × rate per kg (steel ₹95, cast iron ₹115, unless another rate is typed).",
  ] },
  { title: "3. Hub / casting (journals)", points: [
    "Choose Hub (steel, shrink-fitted) or Flange (cast iron, bolted) at the very start of the quotation line. That choice decides the weight sheet, the rate and the costing that opens.",
    "Hub weight comes from Mohit's hub sheet, by pipe diameter. Between two sizes it is worked out in proportion.",
    "Flange weight comes from Mohit's flange sheet, by roller diameter and bearing number (232xx). A roller between two sizes takes the next size up. The raw (casting) weight is what is paid for.",
    "Pipe sizes outside 223–1200 mm are not on the sheet: type the weight.",
    "Amount = weight × rate (steel ₹95, cast iron ₹115 per kg).",
  ] },
  { title: "4. Shaft", points: [
    `Shaft diameter = diameter read from the drawing + ${RULES.shaftExtra} mm extra (tolerance). The extra has its own box.`,
    "Shaft length = the journal lengths on one side added up, × 2 for both sides, + the length that sits inside the hub.",
    `Inside the hub: ${RULES.insideBig} mm each side (${2 * RULES.insideBig} mm in all) when the finished dia is ${RULES.bigRollDia} mm or more; ${RULES.insideSmall} mm each side (${2 * RULES.insideSmall} mm in all) when it is smaller.`,
    "Weight (kg) = dia × dia × 3.14 × 7.8 × length ÷ 4,000,000. Amount = weight × rate per kg.",
  ] },
  { title: "5. Value addition, coating and the rest", points: [
    `Value addition (${RULES.margin}%) is taken on pipe + hub + shaft only.`,
    "Coating = finished dia × face length × rate per sq cm ÷ 100, from the rate card for that roller and coating.",
    "Machining comes from Mohit's machining sheet by finished roller diameter (a size between two rows takes the next size up); you can type another figure. No value addition on it.",
    "Bearing housing, bracket, sleeve and locknut are not part of our standard offer. Fill them only when the client asks, with the market rate; leave them empty otherwise. No value addition on them.",
    "Price for one roll = pipe + hub + shaft + value addition + coating + machining + extras the client asked for. For the order, × quantity, before GST 18%.",
  ] },
];

export { PI, STEEL_DENSITY };

/** The working of the three weights, as plain lines with the real numbers: pipe, hub or flange, shaft. Used under each section of the roll form. */
export function workings(v: Record<string, string>): { pipe: string[]; hub: string[]; shaft: string[]; pipeKg: number; hubKg: number; shaftKg: number; ci: boolean; ready: boolean } {
  const { d, cost } = sheetCost(v, 0);
  const f = (x: number, dd = 0) => x.toLocaleString("en-IN", { maximumFractionDigits: dd, minimumFractionDigits: dd });
  const ci = d.material === "ci";
  const rate = ci ? RULES.castIronRate : RULES.steelRate;
  const ready = d.finished > 0;
  const pipe = ready ? [
    `Pipe dia (OD) = roller dia − 2 × ${f(d.allowEach)} coating allowance = ${f(d.finished)} − 2 × ${f(d.allowEach)} = ${f(d.pipeOd)} mm`,
    `Wall thickness = ${f(d.thk)} mm${d.thkAssumed ? " (assumed: the client has not given it; above 40 mm is recommended)" : ""}`,
    `Pipe ID = OD − 2 × wall = ${f(d.pipeOd)} − 2 × ${f(d.thk)} = ${f(d.pipeId)} mm`,
    `Weight = 3.14 ÷ 4 × (OD × OD − ID × ID) × length × 7.8 ÷ 1,000,000 = 3.14 ÷ 4 × (${f(d.pipeOd)} × ${f(d.pipeOd)} − ${f(d.pipeId)} × ${f(d.pipeId)}) × ${f(d.pipeLen)} × 7.8 ÷ 1,000,000 = ${f(cost.pipeKg, 1)} kg`,
    `Amount = ${f(cost.pipeKg, 1)} kg × ₹${f(d.pipeRate)} (${ci ? "cast iron" : "steel"} rate) = ₹${f(cost.pipeAmt)}`,
  ] : [];
  const hub = ready ? [
    ci ? `Flange weight: ${d.hubHow}${d.hubKg ? ` = ${f(d.hubKg)} kg` : ""}` : `Hub weight: pipe dia ${f(d.pipeOd)} mm → ${d.hubHow}${d.hubKg ? ` = ${f(d.hubKg)} kg` : ""}`,
    `Rate: ${d.hubRateHow}`,
    `Amount = ${f(d.hubKg)} kg × ₹${f(d.hubRate)} = ₹${f(cost.castingAmt)}`,
  ] : [];
  const shaft = d.shaftDrawing > 0 ? [
    `Shaft dia = drawing dia + extra = ${f(d.shaftDrawing)} + ${f(d.shaftExtra)} = ${f(d.shaftDia)} mm`,
    ...(d.lensSum > 0 ? [
      `One side = ${d.lens.join(" + ")} = ${f(d.lensSum)} mm; both sides = ${f(d.lensSum)} × 2 = ${f(d.lensBoth)} mm`,
      `Inside the hub = ${f(d.insideEach)} mm each side × 2 = ${f(d.insideBoth)} mm (${d.finished >= RULES.bigRollDia ? `roll is ${RULES.bigRollDia} mm or more` : `roll is under ${RULES.bigRollDia} mm`})`,
      `Shaft length = ${f(d.lensBoth)} + ${f(d.insideBoth)} = ${f(d.shaftLen)} mm`,
    ] : [`Shaft length: type the journal lengths (one side)`]),
    `Weight = dia × dia × 3.14 × 7.8 × length ÷ 4,000,000 = ${f(d.shaftDia)} × ${f(d.shaftDia)} × 3.14 × 7.8 × ${f(d.shaftLen)} ÷ 4,000,000 = ${f(cost.shaftKg, 1)} kg`,
  ] : [];
  return { pipe, hub, shaft, pipeKg: cost.pipeKg, hubKg: d.hubKg, shaftKg: cost.shaftKg, ci, ready };
}
