// Types for the two costing dashboards (New Roller, Job Work). Pure data: no database, no React, so the screen, the tests and the quotation generator can all import it.

export interface RateLine { section: string; roller: string; coating: string; thickness: string | null; hardness: string | null; min: number | null; std: number | null }
export interface PipeThkRow { upTo: number; range: string | null }          // range "14-20", null = NA
export interface HubRow { upTo: number; kg: number }
export interface FlangeRow { size: number; bearing: number; raw: number | null; finish: number | null }
export interface MachRow { upTo: number; cost: number }
export interface MetalRow { metal: "Steel" | "Cast iron" | "Cast iron hub"; rate: number }
export interface GrindRow { key: "combination" | "pope" | "chilled" | "d100_500" | "d500_1000" | "d1000_up"; type: string; min: number; std: number }
export interface RepairRow { key: "seat_shaft" | "change_50_100" | "change_100_150"; type: string; min: number; std: number }

/** Every lookup table the costing uses. Stored (versioned, editable) in the database; the pure functions only ever receive them as an argument. */
export interface Tables {
  rateCard: RateLine[];
  pipeThickness: PipeThkRow[];
  hubWeight: HubRow[];
  flangeWeight: FlangeRow[];
  machining: MachRow[];
  metalRates: MetalRow[];
  grindingRates: GrindRow[];
  repairRates: RepairRow[];
}
export type TableName = keyof Tables;
export const TABLE_NAMES: TableName[] = ["rateCard", "pipeThickness", "hubWeight", "flangeWeight", "machining", "metalRates", "grindingRates", "repairRates"];
export type TableVersions = Partial<Record<TableName, number>>;

export type Metal = "" | "Steel" | "Cast iron";
export type RateUse = "Std" | "Min";
export interface Missing { item: string; ask: string }
export interface Part { key: string; label: string; value: number | null }

export interface Header { client: string; contact: string; enquiryNo: string; salesManager: string; drawingNo: string }

export interface NewRollInput extends Header {
  line: number | null;                 // index into tables.rateCard
  qty: number | null;
  dia: number | null; fl: number | null;
  coatThk: number | null;              // typed, or from the enquiry / drawing
  coatRate: number | null;             // typed rate, wins over Std / Min
  rateUse: RateUse;
  bearingNo: string; bearingCentre: number | null; bearingHouse: number | null; sleeve: string;
  pipeMetal: Metal; hubMetal: Metal; shaftMetal: Metal;
  shrinkHub: boolean; flanges: boolean;  // drawing rules 2 and 3
  flangeMetal?: "" | "C.S" | "Cast iron";   // for a Cast iron pipe: the metal of its bolted flanges (blank = C.S)
  pipeThk: number | null;
  rawFinish: "" | "Raw" | "Finish";
  shaftOd: number | null; shaftLen: number | null;
  journalLens?: string;               // the journal steps on ONE side of the roll from the drawing, e.g. "45+87+70+49": the shaft length is worked out from them
  insideEach?: number | null;         // mm of shaft inside the hub on each side (blank = the rule: 300 under 500 mm dia, 500 from 500 mm dia)
  marginPct: number | null;
  sleeveCost: number | null; otherWhat: string; otherAmount: number | null;
  // every calculated value can be typed over by hand (a typed value always wins); all optional so costings saved earlier still open
  finalPrice?: number | null; finalReason?: string; quotedPrice?: number | null;   // the price that goes on the quotation when it is not the costing's total
  finalAdjMode?: "set" | "reduce" | "add" | "reducePct" | "addPct"; finalAdjValue?: number | null;   // how the final price was reached: typed, or the costing reduced / increased by an amount or a percentage
  ov?: Record<string, number | null>;   // any other calculated box typed over by hand: pipeId, pipeLength, pipeCost, hubCost, flangeCost, shaftCost, margin, coatCost, machCost
  rulesV?: number;                    // 1 = the pipe rules of 2026-11-19 apply (CI pipe minimum thickness + 5 mm, pipe length + 70 mm); a costing approved before them has none and keeps its old working
  odAllow?: number | null;            // machining allowance added to the pipe OD (default 30 mm)
  pipeOdOv?: number | null; pipeWeightOv?: number | null; hubWeightOv?: number | null;
  pipeRateOv?: number | null; hubRateOv?: number | null; shaftRateOv?: number | null; flangeRateOv?: number | null;   // metal rates Rs/kg typed over the table's
  flangeSizeOv?: number | null; bearingSizeOv?: number | null; flangeWeightOv?: number | null; shaftWeightOv?: number | null;
}

export type Src = "typed" | "table" | "card" | "rule" | "enquiry";

export interface NewRollResult {
  line: RateLine | null;
  coating: string | null; hardness: string | null;
  coatThk: number | null; coatThkSrc: Src | null;
  od: number | null; finishedOd: number | null; odAllow: number; odSrc: Src | null;
  ptRow: PipeThkRow | null; pt: number | null; ptSrc: Src | null; ptNote: string | null; pipeLen: number | null; quoteOd: number | null; id: number | null;
  decided: { pipe: Metal; hub: Metal; shaft: Metal; rule: 0 | 1 | 2 | 3 | 4 | 5 | 6; why: string };
  pipeWeightSrc: Src | null; hubWeightSrc: Src | null; flangeSizeSrc: Src | null; bearingSizeSrc: Src | null; flangeWeightSrc: Src | null; shaftWeightSrc: Src | null;
  pipeWeight: number | null; pipeRate: number | null; pipeCost: number | null;
  hubRow: HubRow | null; hubWeight: number | null; hubRate: number | null; hubCost: number | null;
  flangeMetal: "C.S" | "Cast iron" | null;
  flangeRate: number | null;
  flangeSize: number | null; bearingSize: number | null; flangeWeight: number | null; flangeCost: number | null;
  casting: number | null; castingLabel: "Hub" | "Flange";
  shaftOn: boolean;                     // false for a Cast iron pipe (flange): no shaft is costed
  shaftLen: number | null; shaftLenSrc: Src | null; journalSum: number | null; insideEachUsed: number | null; shaftWork: string[]; shaftRows: [string, string, string][];   // the shaft length, where it came from, and the working in plain lines
  shaftOd: number | null; shaftOdSrc: Src | null; shaftWeight: number | null; shaftRate: number | null; shaftCost: number | null;
  marginPct: number | null; margin: number | null;
  coatRate: number | null; coatRateSrc: Src | null; coatCost: number | null;
  machRow: MachRow | null; machAbove: boolean; machCost: number | null;
  sleeveCost: number; otherAmount: number;
  parts: Part[];
  total: number | null;
  na: string[];                         // field ids that are NA (shown red)
  missing: Missing[];
  conf: string[];
  flags: string[];                      // things to check with the sales manager (shown beside the section they concern)
}

export type JobOption = 0 | 1 | 2 | 3 | 4 | 5 | 6;
/** The 7 options: [label, re-coating, grinding, repair] */
export const JOB_OPTIONS: [string, boolean, boolean, boolean][] = [
  ["Re-coating", true, false, false], ["Grinding", false, true, false], ["Repair", false, false, true],
  ["Re-coating + Grinding", true, true, false], ["Re-coating + Repair", true, false, true], ["Grinding + Repair", false, true, true],
  ["Re-coating + Grinding + Repair", true, true, true],
];

export interface JobWorkInput extends Header {
  line: number | null;
  coatThk?: number | null;              // coating thickness typed by hand (or from the enquiry); blank = the rate card's. Goes to the quotation; the price is by area and rate
  qty: number | null;
  dia: number | null; fl: number | null;
  cambering: string;
  option: JobOption | null;
  text: string;                         // the enquiry words, for picking the grinding / repair row automatically
  coatRate: number | null; coatUse: RateUse;
  grindKey: GrindRow["key"] | null;     // null = pick automatically
  grindRate: number | null; grindUse: RateUse;
  repairKey: RepairRow["key"] | null;
  repairRate: number | null; repairUse: RateUse;
  sides: number | null; otherRepair: number | null;
  finalPrice?: number | null; finalReason?: string; quotedPrice?: number | null;   // the price that goes on the quotation when it is not the costing's total
  finalAdjMode?: "set" | "reduce" | "add" | "reducePct" | "addPct"; finalAdjValue?: number | null;   // how the final price was reached: typed, or the costing reduced / increased by an amount or a percentage
  ov?: Record<string, number | null>;   // a calculated cost typed over by hand: coatCost, grindCost, repairCost
}

export interface JobWorkResult {
  line: RateLine | null;
  flags: [boolean, boolean, boolean];
  coatRate: number | null; coatRateSrc: Src | null; coatCost: number | null;
  grind: GrindRow | null; grindKey: GrindRow["key"] | null; grindRate: number | null; grindRateSrc: Src | null; grindCost: number | null;
  repair: RepairRow | null; repairKey: RepairRow["key"] | null; repairRate: number | null; repairRateSrc: Src | null; repairCost: number | null;
  sides: number | null;
  parts: Part[];                        // only the sections that are part of the chosen option
  total: number | null;                 // one roller
  totalQty: number | null;              // for the quantity, null when the quantity is not given
  na: string[];
  missing: Missing[];
}
