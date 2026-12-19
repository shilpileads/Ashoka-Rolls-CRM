// Mohit's costing logic (1234.xlsx). Pure functions so they can run in the browser and on the server.
export const PI = 3.14;
export const STEEL_DENSITY = 7.8;

export const n = (v: unknown): number => {
  const x = typeof v === "number" ? v : parseFloat(String(v ?? "").replace(/,/g, ""));
  return Number.isFinite(x) ? x : 0;
};

/** Shell / pipe weight in kg. OD, thickness, length in mm. */
export const pipeWeight = (od: number, thk: number, len: number) =>
  ((od - thk) * thk * PI * STEEL_DENSITY * len) / 1_000_000;

/** Solid shaft weight in kg. Dia, length in mm. */
export const shaftWeight = (dia: number, len: number) => (dia * dia * PI * STEEL_DENSITY * len) / 4_000_000;

/** Coating / grinding amount in Rs. Dia, FL in mm; rate in Rs / sq cm (Mohit's sheet divides by 100). */
export const coatingAmount = (dia: number, fl: number, rate: number) => (dia * fl * rate) / 100;

export interface NewRollInput {
  pipeOd: number; pipeThk: number; pipeLen: number; pipeRate: number;      // Rs/kg
  castingKg: number; castingRate: number;                                  // Rs/kg
  shaftDia: number; shaftLen: number; shaftRate: number;                   // Rs/kg
  coatDia: number; coatFl: number; coatRate: number;                       // Rs / sq cm
  machining: number;
  sub1: number; sub2: number; sub3: number; sub4?: number;
  marginPct: number;                                                       // default 40
}

export interface NewRollCost {
  pipeKg: number; pipeAmt: number;
  castingAmt: number;
  shaftKg: number; shaftAmt: number;
  coatingAmt: number;
  machining: number;
  subs: number;
  margin: number;
  total: number;
}

/** Margin applies to pipe + casting + shaft only (not coating / machining), as in Mohit's sheet (F38 = (F24+D14+G3)*40/100). */
export function newRollCost(i: NewRollInput): NewRollCost {
  const pipeKg = pipeWeight(i.pipeOd, i.pipeThk, i.pipeLen);
  const pipeAmt = pipeKg * i.pipeRate;
  const castingAmt = i.castingKg * i.castingRate;
  const shaftKg = shaftWeight(i.shaftDia, i.shaftLen);
  const shaftAmt = shaftKg * i.shaftRate;
  const coatingAmt = coatingAmount(i.coatDia, i.coatFl, i.coatRate);
  const subs = i.sub1 + i.sub2 + i.sub3 + (i.sub4 ?? 0);
  const margin = ((pipeAmt + castingAmt + shaftAmt) * i.marginPct) / 100;
  const total = pipeAmt + castingAmt + shaftAmt + coatingAmt + i.machining + subs + margin;
  return { pipeKg, pipeAmt, castingAmt, shaftKg, shaftAmt, coatingAmt, machining: i.machining, subs, margin, total };
}

export const inr = (v: number) =>
  "Rs " + Math.round(v).toLocaleString("en-IN");

/** "Rs 3,27,000" style used on Ashoka quotations (no prefix). */
export const inrPlain = (v: number) => Math.round(v).toLocaleString("en-IN");
