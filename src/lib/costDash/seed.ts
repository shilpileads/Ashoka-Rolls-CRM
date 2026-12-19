import type { Tables } from "./types";

/** The lookup tables exactly as in the build spec (copied from the costing sheet, November 2026). Used ONCE to fill the database; after that the database copy (editable, versioned) is the source and the screens never read this file. */
const L = (section: string, roller: string, coating: string, thickness: string | null, hardness: string | null, min: number | null, std: number | null) => ({ section, roller, coating, thickness, hardness, min, std });

export const SEED_TABLES: Tables = {
  rateCard: [
    L("Forming", "Breast Roll", "Ash Black", "12-15", "100° Shore A", 3, 5),
    L("Forming", "Wire Roll with Ceramic coating", "Ash Ceramic", "3-5", "90° Shore A", 20, 22),
    L("Forming", "Wire Return Roll / Wire Felt Roll", "Ash Black", "8-10", "100° Shore A", 2.25, 2.5),
    L("Forming", "Wire Couch Roll", "Ash Fourd", "15-16", "94-98° Shore A", 8, 8),
    L("Forming", "Mould Couch Roll", "Ash Softex", "25", "35-45° Shore A", 8, 8),
    L("Forming", "Lump Breaker Roll", "Ash Softex", null, null, null, null),
    L("Forming", "Top Wire Breast Roll", "Ash Black", "12-15", "100° Shore A", 3, 5),
    L("Forming", "Top Wire Breast Roll", "Ash Rock", "12-15", "100° Shore A", 4.25, 8),
    L("Forming", "Top Wire Couch Roll", "Ash Fourd", "18-20", "95° Shore A", 8, 8),
    L("Forming", "Bottom Wire Couch Roll", "Ash Fourd", "18-20", "95° Shore A", 8, 8),
    L("Press", "Press Top Roll - Plain", "Ash Rock", "17-18", "100° Shore A", 8, 8),
    L("Press", "Press Top Roll - BDR", "Ash Tech Press BD", "22-25", "92-94° Shore A", 10, 12),
    L("Press", "Press Bottom Roll - Plain", "Ash Mate", "20-22", "83-88° Shore A", 8, 8),
    L("Press", "Press Bottom Roll - BDR", "Ash Tech Press BD", "22-25", "92-94° Shore A", 10, 12),
    L("Press", "Felt Roll", "Ash Nite", "8-10", "100° Shore A", 1.25, 1.5),
    L("Press", "Felt Roll", "Ash Black", "8-10", "100° Shore A", 2.25, 3),
    L("Drying", "Screen Roll / Felt Roll", "Ash Nite", "8-10", "100° Shore A", 1.25, 1.5),
    L("Drying", "Drive Roll", "Ash Black", "8-10", "100° Shore A", 2.25, 2.5),
    L("Drying", "Touch Roll", "Ash Touch", "22-25", "90° Shore A", 8, 8),
    L("Drying", "Backing Roll", "Ash Kote", "20-25", "68-72° Shore A", null, null),
    L("Size Press", "Size Press Top Roll", "Ash Rock", "18-20", "100° Shore A", 8, 8),
    L("Size Press", "Size Press Bottom Roll", "Ash Mate", "22-25", "90° Shore A", 8, 8),
    L("Size Press", "Size Press Bottom Roll-PU", "PU Coating", "20-25", "90° Shore A", 30, 30),
    L("Size Press", "Applicator Roller", "Ash Mate", "22-25", "90° Shore A", null, null),
    L("Reel", "Tambour Roll - Ash Tan", "Ash Tan", "10", "95° Shore A", 4, 4.25),
    L("Reel", "Tambour Roll - Ash Nite", "Ash Nite", "8-10", "100° Shore A", 1.5, 1.5),
  ],
  pipeThickness: [
    { upTo: 223, range: "14-20" }, { upTo: 273, range: "16-22" }, { upTo: 323, range: "16-22" }, { upTo: 348, range: "16-22" }, { upTo: 356, range: "16-22" },
    { upTo: 406, range: "18-25" }, { upTo: 508, range: "25-40" }, { upTo: 560, range: "25-40" }, { upTo: 610, range: "28-40" }, { upTo: 760, range: "30-55" },
    { upTo: 800, range: "32-55" }, { upTo: 910, range: "35-60" }, { upTo: 1200, range: "60" },
  ],
  hubWeight: [
    { upTo: 223, kg: 120 }, { upTo: 273, kg: 180 }, { upTo: 323, kg: 220 }, { upTo: 348, kg: 250 }, { upTo: 356, kg: 260 }, { upTo: 406, kg: 400 },
    { upTo: 508, kg: 700 }, { upTo: 560, kg: 800 }, { upTo: 610, kg: 1000 }, { upTo: 760, kg: 1300 }, { upTo: 800, kg: 1500 }, { upTo: 910, kg: 1800 }, { upTo: 1200, kg: 3000 },
  ],
  flangeWeight: ([
    [800, 44, 2200, 1700], [800, 48, 2200, 1700], [800, 52, 2400, 2000], [800, 56, 2700, 2000], [950, 48, 2200, 1600],
    [1000, 44, 2700, 2200], [1000, 48, 2700, 2000], [1000, 52, 3000, 2200], [1000, 56, 3000, 2200], [1000, 62, 3200, 2500], [1000, 68, 3600, null], [1000, 72, 3700, null],
    [1200, 64, 3800, null], [1200, 68, 4000, null], [1200, 72, 4100, 3200], [1200, 76, 4300, 3400], [1200, 84, 4700, 3500],
    [1400, 68, 5200, null], [1400, 72, 5400, null], [1400, 76, 6000, null], [1400, 84, 6000, 5000],
    [1500, 68, 6300, 5000], [1500, 72, 6300, 5000], [1500, 76, 7300, 5500], [1500, 84, 7500, 5500], [1500, 92, 8800, null], [1500, 96, 9300, 6000],
    [1600, 96, 10000, 7000],
  ] as [number, number, number, number | null][]).map(([size, bearing, raw, finish]) => ({ size, bearing, raw, finish })),
  machining: [
    { upTo: 150, cost: 5000 }, { upTo: 219, cost: 7000 }, { upTo: 290, cost: 8000 }, { upTo: 340, cost: 9000 }, { upTo: 370, cost: 10000 }, { upTo: 425, cost: 15000 },
    { upTo: 510, cost: 35000 }, { upTo: 560, cost: 35000 }, { upTo: 610, cost: 45000 }, { upTo: 760, cost: 55000 }, { upTo: 800, cost: 55000 }, { upTo: 910, cost: 60000 }, { upTo: 1200, cost: 80000 },
  ],
  metalRates: [{ metal: "Steel", rate: 95 }, { metal: "Cast iron", rate: 115 }, { metal: "Cast iron hub", rate: 90 }],
  grindingRates: [
    { key: "combination", type: "Combination Roller", min: 2, std: 2.5 },
    { key: "pope", type: "Pope Reel", min: 4, std: 4 },
    { key: "chilled", type: "Chilled Roller", min: 2.5, std: 3.25 },
    { key: "d100_500", type: "Any other roller, 100-500 mm dia", min: 0.5, std: 0.5 },
    { key: "d500_1000", type: "Any other roller, 500-1000 mm dia", min: 0.6, std: 0.6 },
    { key: "d1000_up", type: "Any other roller, 1000 mm dia and above", min: 0.9, std: 0.9 },
  ],
  repairRates: [
    { key: "seat_shaft", type: "Bearing seat repair / Shaft repair", min: 3000, std: 4000 },
    { key: "change_50_100", type: "Shaft change, roller dia 50-100 mm", min: 7000, std: 8000 },
    { key: "change_100_150", type: "Shaft change, roller dia 100-150 mm", min: 9000, std: 10000 },
  ],
};
