// What a roll line can hold, and which of it matters for a given job. Pure functions: used by the form and by the server.
export type Tier = "need" | "opt" | "na";
export type FieldKey =
  | "dia" | "fl" | "oal" | "shell_od" | "shell_thk" | "id_mm" | "hub_od" | "shaft_od" | "shaft_len" | "bearing_no" | "sleeve" | "bearing_centre"
  | "camber" | "drilling" | "coating" | "coating_thickness" | "hardness" | "shell_material" | "shaft_material" | "journal_type"
  | "journal_lens" | "construction" | "roll_material" | "dyn_balancing" | "repair_work" | "drawing_no" | "other_spec" | "rate_sqcm" | "price_each";

export interface FieldDef { key: FieldKey; label: string; kind: "num" | "text"; group: "Size" | "Pipe / Shell" | "Hub / Flange" | "Shaft" | "Bearings" | "Surface" | "Price" | "Other" }

export const FIELDS: FieldDef[] = [
  { key: "dia", label: "Diameter (mm)", kind: "num", group: "Size" },
  { key: "fl", label: "Face length (mm)", kind: "num", group: "Size" },
  { key: "oal", label: "Overall length (mm)", kind: "num", group: "Size" },
  { key: "shell_od", label: "Pipe dia = OD (mm)", kind: "num", group: "Pipe / Shell" },
  { key: "shell_thk", label: "Pipe wall thickness (mm)", kind: "num", group: "Pipe / Shell" },
  { key: "id_mm", label: "Pipe inside diameter, ID (mm)", kind: "num", group: "Pipe / Shell" },
  { key: "shell_material", label: "Pipe / shell material", kind: "text", group: "Pipe / Shell" },
  { key: "roll_material", label: "Steel or cast iron", kind: "text", group: "Hub / Flange" },
  { key: "construction", label: "Hub (shrink-fitted) or flange (bolted)", kind: "text", group: "Hub / Flange" },
  { key: "hub_od", label: "Hub outside diameter (mm)", kind: "num", group: "Hub / Flange" },
  { key: "shaft_od", label: "Shaft diameter on drawing (mm)", kind: "num", group: "Shaft" },
  { key: "journal_lens", label: "Journal lengths, one side (mm), e.g. 218+261+150", kind: "text", group: "Shaft" },
  { key: "shaft_len", label: "Shaft length (mm)", kind: "num", group: "Shaft" },
  { key: "shaft_material", label: "Shaft material", kind: "text", group: "Shaft" },
  { key: "bearing_no", label: "Bearing number", kind: "text", group: "Bearings" },
  { key: "sleeve", label: "Sleeve (on the drawing, with the bearing)", kind: "text", group: "Bearings" },
  { key: "bearing_centre", label: "Bearing centre distance (mm)", kind: "num", group: "Bearings" },
  { key: "journal_type", label: "Journal type", kind: "text", group: "Bearings" },
  { key: "coating_thickness", label: "Coating thickness (mm)", kind: "text", group: "Surface" },
  { key: "hardness", label: "Hardness", kind: "text", group: "Surface" },
  { key: "camber", label: "Camber / crown", kind: "text", group: "Surface" },
  { key: "drilling", label: "Drilling", kind: "text", group: "Surface" },
  { key: "dyn_balancing", label: "Dynamic balancing", kind: "text", group: "Other" },
  { key: "repair_work", label: "Repair work needed", kind: "text", group: "Other" },
  { key: "drawing_no", label: "Drawing number", kind: "text", group: "Other" },
  { key: "other_spec", label: "Other details the client gave", kind: "text", group: "Other" },
  { key: "rate_sqcm", label: "Agreed rate per sq cm (₹)", kind: "num", group: "Price" },
  { key: "price_each", label: "Agreed price each (₹)", kind: "num", group: "Price" },
];

export const WORK_KINDS = ["Recoating", "Grinding", "Repair", "Recoating + Grinding", "Recoating + Repair", "Grinding + Repair", "Recoating + Grinding + Repair"];

/** Which fields matter for this job. need = ask the client if missing, opt = nice to have, na = does not apply. */
export function tiers(work: string, kind: string): Record<FieldKey, Tier> {
  const t = Object.fromEntries(FIELDS.map((f) => [f.key, "na" as Tier])) as Record<FieldKey, Tier>;
  t.dia = "need"; t.fl = "need"; t.drawing_no = "opt"; t.other_spec = "opt"; t.oal = "opt"; t.rate_sqcm = "opt"; t.price_each = "opt";
  // pipe, steel or cast iron, hub or flange belong to a new roll's costing only: a re-coating or grinding job does not show them (a repair asks for what it needs below)
  if (work === "new_roll") {
    for (const k of ["shell_od", "shell_thk", "shaft_od", "shaft_len", "bearing_no", "bearing_centre", "shell_material", "shaft_material"] as FieldKey[]) t[k] = "need";
    t.sleeve = "opt";
    for (const k of ["journal_lens", "construction", "roll_material"] as FieldKey[]) t[k] = "opt";
    for (const k of ["hub_od", "id_mm", "camber", "drilling", "journal_type", "dyn_balancing", "coating_thickness", "hardness", "coating"] as FieldKey[]) t[k] = "opt";
    return t;
  }
  const rec = /coat|rubber|plat|lining/i.test(kind), grind = /grind/i.test(kind), rep = /repair|rebuild|overhaul|refurb/i.test(kind);
  t.dyn_balancing = "opt";
  if (!kind.trim()) { for (const k of ["coating", "coating_thickness", "hardness", "camber", "drilling", "repair_work"] as FieldKey[]) t[k] = "opt"; return t; }
  if (rec) { t.coating = "need"; t.coating_thickness = "opt"; t.hardness = "opt"; }
  if (grind) { t.camber = "need"; t.hardness = "opt"; }
  if (rep) { t.repair_work = "need"; for (const k of ["shell_od", "shell_thk", "shaft_od", "shaft_len", "journal_type", "bearing_no", "bearing_centre", "drilling"] as FieldKey[]) t[k] = "opt"; }
  return t;
}

export type FieldStatus = Partial<Record<FieldKey, "na" | "missing">>;

/** What is not applicable, and what is relevant but still missing, for a saved roll. */
export function statusOf(work: string, kind: string, values: Partial<Record<FieldKey, unknown>>, manualNa: string[] = []): FieldStatus {
  const t = tiers(work, kind);
  const out: FieldStatus = {};
  for (const f of FIELDS) {
    const v = values[f.key];
    const empty = v === null || v === undefined || String(v).trim() === "";
    if (manualNa.includes(f.key)) out[f.key] = "na";
    else if (t[f.key] === "na" && empty) out[f.key] = "na";
    else if (t[f.key] === "need" && empty) out[f.key] = "missing";
  }
  return out;
}
