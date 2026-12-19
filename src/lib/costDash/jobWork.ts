import type { GrindRow, JobWorkInput, JobWorkResult, Missing, Part, RepairRow, Src, Tables } from "./types";
import { JOB_OPTIONS } from "./types";

/** The grinding row picked automatically: a named roller (combination / pope reel / chilled) from the enquiry or roller name, otherwise by finished dia. null when nothing is known. */
export function autoGrindKey(text: string, rollerName: string, dia: number | null): GrindRow["key"] | null {
  const t = `${text} ${rollerName}`.toLowerCase();
  if (/combination/.test(t)) return "combination";
  if (/pope/.test(t)) return "pope";
  if (/chilled/.test(t)) return "chilled";
  if (dia == null) return null;
  return dia <= 500 ? "d100_500" : dia <= 1000 ? "d500_1000" : "d1000_up";
}

/** The repair row picked automatically: "shaft change" uses the dia row (up to 100, up to 150; none above 150); other repair words use bearing seat / shaft repair. null when the enquiry says neither. */
export function autoRepairKey(text: string, dia: number | null): RepairRow["key"] | null {
  const t = text.toLowerCase();
  if (/shaft change/.test(t)) { if (dia != null && dia <= 100) return "change_50_100"; if (dia != null && dia <= 150) return "change_100_150"; return null; }
  if (/repair|bearing (seat|sheet)|journal/.test(t)) return "seat_shaft";
  return null;
}

/**
 * The Job Work costing: ONE pure function (spec section 6). Total (one roller) = the sections that are part of the chosen option, NA if any of them is NA.
 * Total for the quantity = total x quantity; a blank quantity is not a missing item (the total shown is for one roller).
 */
export function costJobWork(i: JobWorkInput, T: Tables): JobWorkResult {
  const L = i.line != null ? T.rateCard[i.line] ?? null : null;
  const f: [boolean, boolean, boolean] = i.option == null ? [false, false, false] : [JOB_OPTIONS[i.option][1], JOB_OPTIONS[i.option][2], JOB_OPTIONS[i.option][3]];
  const dia = i.dia, fl = i.fl;
  const miss: Missing[] = [], na: string[] = [];
  const ovn = (k: string, auto: number | null): number | null => (i.ov?.[k] != null ? (i.ov[k] as number) : auto);   // a typed value always wins

  // 1 re-coating
  let cr: number | null = null, crSrc: Src | null = null;
  if (i.coatRate != null) { cr = i.coatRate; crSrc = "typed"; }
  else if (L) { const v = i.coatUse === "Min" ? L.min : L.std; if (v != null) { cr = v; crSrc = "card"; } }
  const rc = ovn("coatCost", dia != null && fl != null && cr != null ? (dia * fl * cr) / 100 : null);

  // 2 grinding
  const gKey = i.grindKey ?? autoGrindKey(i.text, L ? L.roller : "", dia);
  const G = gKey ? T.grindingRates.find((g) => g.key === gKey) ?? null : null;
  let gr: number | null = null, grSrc: Src | null = null;
  if (i.grindRate != null) { gr = i.grindRate; grSrc = "typed"; }
  else if (G) { gr = i.grindUse === "Min" ? G.min : G.std; grSrc = "table"; }
  const gc = ovn("grindCost", dia != null && fl != null && gr != null ? (dia * fl * gr) / 100 : null);

  // 3 repair
  const pKey = i.repairKey ?? autoRepairKey(i.text, dia);
  const P = pKey ? T.repairRates.find((p) => p.key === pKey) ?? null : null;
  let rr: number | null = null, rrSrc: Src | null = null;
  if (i.repairRate != null) { rr = i.repairRate; rrSrc = "typed"; }
  else if (P) { rr = i.repairUse === "Min" ? P.min : P.std; rrSrc = "table"; }
  const sd = i.sides;
  const pc = ovn("repairCost", sd != null && rr != null ? sd * rr + (i.otherRepair ?? 0) : null);

  const all: Part[] = [
    { key: "recoating", label: "Re-coating", value: rc },
    { key: "grinding", label: "Grinding", value: gc },
    { key: "repair", label: "Repair", value: pc },
  ];
  const parts = all.filter((_, k) => f[k]);
  const total = parts.length && parts.every((p) => p.value != null) ? parts.reduce((a, p) => a + (p.value as number), 0) : null;
  const q = i.qty;
  const totalQty = total != null && q != null && q > 0 ? total * q : null;

  // Missing and NA
  if (i.option == null) miss.push({ item: "Job work type is not clear from the enquiry: pick one of the 7 options", ask: "client / sales manager" });
  if (!i.client.trim()) na.push("client");
  if (!i.contact.trim()) na.push("contact");
  if (!i.enquiryNo.trim()) na.push("enquiryNo");
  if (!i.salesManager.trim()) na.push("salesManager");
  if (!i.drawingNo.trim()) na.push("drawingNo");
  if (f[0] || f[1]) {
    if (dia == null) { miss.push({ item: "Finished dia", ask: "client / enquiry" }); na.push("dia"); }
    if (fl == null) { miss.push({ item: "Face length", ask: "client / enquiry" }); na.push("fl"); }
    if (!i.cambering.trim()) { miss.push({ item: "Cambering requirement", ask: "the client" }); na.push("cambering"); }
  }
  if (!L) na.push("line");
  if (f[0]) {
    if (!L) miss.push({ item: "Roller line (rate card)", ask: "enquiry: which roller" });
    else if (cr == null) { miss.push({ item: `Coating rate for ${L.roller} | ${L.coating} is not on the rate card (Ask Mohit). Type a rate.`, ask: "Mohit" }); na.push("coatRate"); }
  }
  if (f[1]) {
    if (!G) { miss.push({ item: "Grinding type", ask: "enquiry / finished dia" }); na.push("grindKey"); }
    else if (gr == null) { miss.push({ item: "Grinding rate", ask: "type a rate" }); na.push("grindRate"); }
  }
  if (f[2]) {
    if (!P) { miss.push({ item: /shaft change/i.test(i.text) && dia != null && dia > 150 ? "Repair rate: no shaft change row above 150 mm dia" : "Repair type (as per drawing)", ask: /shaft change/i.test(i.text) && dia != null && dia > 150 ? "Mohit" : "client / drawing" }); na.push("repairKey"); }
    else if (rr == null) { miss.push({ item: "Repair rate", ask: "type a rate" }); na.push("repairRate"); }
    if (sd == null) { miss.push({ item: "Sides (how many sides to repair)", ask: "client / drawing" }); na.push("sides"); }
  }

  return {
    line: L, flags: f,
    coatRate: cr, coatRateSrc: crSrc, coatCost: rc,
    grind: G, grindKey: gKey, grindRate: gr, grindRateSrc: grSrc, grindCost: gc,
    repair: P, repairKey: pKey, repairRate: rr, repairRateSrc: rrSrc, repairCost: pc,
    sides: sd, parts, total, totalQty, na, missing: miss,
  };
}
