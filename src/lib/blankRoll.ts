// A "roller line" that says nothing: a reader of a mail or a photo sometimes adds one called Unknown with no size, coating or anything else.
// It is never shown as a roller (a costing tab, a quotation line) and is not saved by the enquiry desk.
const NAMES = "^(unknown|unnamed|unidentified|not (known|specified|mentioned|given))$";

/** SQL condition on enquiry_rolls that leaves such lines out. */
export const NOT_BLANK_ROLL = (p = "") =>
  `NOT (COALESCE(trim(${p}roll_type),'') ~* '${NAMES}' AND ${p}dia IS NULL AND ${p}fl IS NULL AND COALESCE(${p}coating,'')='' AND COALESCE(${p}our_coating,'')='' AND COALESCE(${p}bearing_no,'')='' AND COALESCE(${p}repair_work,'')='' AND COALESCE(${p}other_spec,'')='')`;

/** The same test for a line about to be saved. */
export const isBlankRoll = (name: string | null | undefined, ...details: unknown[]) =>
  new RegExp(NAMES, "i").test((name ?? "").trim()) && details.every((d) => d == null || String(d).trim() === "" || d === 0);
