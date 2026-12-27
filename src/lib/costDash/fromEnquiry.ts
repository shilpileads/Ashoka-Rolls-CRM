// Reads a SAVED enquiry (and one of its roller lines) and turns it into costing inputs. Structured fields first; the text parser (spec section 7) only fills what is still missing.
// Never assumes: no match means null / "". Nothing is carried over from any other enquiry.
import { NOT_BLANK_ROLL } from "../blankRoll";
import { query } from "../db";
import { jobOptionFrom, matchLine, parseEnquiryText } from "./parse";
import { upperEnd } from "./newRoll";
import { resolveLocation } from "../clientLocation";
import type { Header, JobOption, JobWorkInput, Metal, NewRollInput, Tables } from "./types";

export interface RollRow {
  id: number; line_no: number; section: string | null; roll_type: string | null; coating: string | null; position: string | null; qty: number; drawing_no: string | null;
  dia: number | null; fl: number | null; camber: string | null; other_spec: string | null; coating_thickness: string | null; hardness: string | null; repair_work: string | null;
  bearing_no: string | null; bearing_centre: number | null; shaft_od: number | null; shaft_len: number | null; journal_lens: string | null; shell_material: string | null; shaft_material: string | null; shell_od: number | null; shell_thk: number | null;
  work_kind: string | null; field_status: Record<string, string> | null;
}
/** The type of work of one roller line: its own setting if it has one, else the enquiry's type. */
export const kindOfRoll = (r: { work_kind: string | null } | null, enquiryType: string): "new_roll" | "job_work" => (r?.work_kind === "new_roll" || r?.work_kind === "job_work" ? r.work_kind : enquiryType === "new_roll" ? "new_roll" : "job_work");
export interface EnquiryBits {
  id: number; enquiry_no: string; enquiry_date: string | null; enquiry_type: string; jobwork_types: string | null; subject: string | null; source: string | null; remarks: string | null; details_asked: string | null; client_message: string | null; stage: string; status: string;
  client: string; contact: string | null; address: string | null; city: string | null; state: string | null; manager: string | null;
}
export interface Picked { sources: Record<string, string>; enquiry: EnquiryBits; roll: RollRow | null; rolls: RollRow[]; kind: "new_roll" | "job_work"; text: string; newRoll: NewRollInput; jobWork: JobWorkInput; pickedNote: string }

const metalOf = (s: string | null): Metal => { const t = (s ?? "").toLowerCase(); if (/cast|\bci\b|iron/.test(t)) return "Cast iron"; if (/steel|\bms\b|\bss\b|en\d/.test(t)) return "Steel"; return ""; };
/** 2026-11-16 -> 16 Nov 2026 (read from the text, so no time zone can move the day) */
const dateTxt = (d: string | null) => { const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(d ?? ""); return m ? `${+m[3]} ${["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"][+m[2] - 1]} ${m[1]}` : ""; };

export async function loadEnquiryBits(enquiryId: number): Promise<{ enquiry: EnquiryBits; rolls: RollRow[]; mailText: string } | null> {
  const e = await query<EnquiryBits>(
    `SELECT e.id, e.enquiry_no, e.enquiry_date::text AS enquiry_date, e.enquiry_type, e.jobwork_types, e.subject, e.source, e.remarks, e.details_asked, left(e.client_message, 3000) AS client_message, e.stage, e.status,
            c.name || COALESCE(' / ' || NULLIF(c.aka,''), '') AS client, ct.name AS contact, COALESCE(NULLIF(ad.address,''), NULLIF(c.address,''), '') AS address, COALESCE(NULLIF(ad.city,''), NULLIF(c.city,''), '') AS city,
            COALESCE(NULLIF(ad.state,''), NULLIF(c.state,''), (SELECT x.state FROM client_addresses x WHERE x.client_id=c.id AND COALESCE(x.state,'')<>'' ORDER BY x.id LIMIT 1), '') AS state, u.name AS manager
     FROM enquiries e JOIN clients c ON c.id=e.client_id LEFT JOIN contacts ct ON ct.id=e.contact_id LEFT JOIN client_addresses ad ON ad.id=e.address_id LEFT JOIN app_users u ON u.id=e.sales_manager_id WHERE e.id=$1`, [enquiryId]);
  if (!e[0]) return null;
  const rolls = await query<RollRow>(
    `SELECT id, line_no, section, roll_type, coating, position, qty, drawing_no, dia, fl, camber, other_spec, coating_thickness, hardness, repair_work, bearing_no, bearing_centre, shaft_od, shaft_len, journal_lens, shell_material, shaft_material, shell_od, shell_thk, work_kind, field_status
     FROM enquiry_rolls WHERE enquiry_id=$1 AND ${NOT_BLANK_ROLL()} ORDER BY line_no, id`, [enquiryId]);
  const m = await query<{ t: string | null }>("SELECT left(body_text, 2500) AS t FROM emails WHERE enquiry_id=$1 AND direction='in' ORDER BY sent_at LIMIT 1", [enquiryId]);
  return { enquiry: e[0], rolls, mailText: m[0]?.t ?? "" };
}

export async function pickFromEnquiry(enquiryId: number, rollId: number | null, T: Tables): Promise<Picked | null> {
  const b = await loadEnquiryBits(enquiryId);
  if (!b) return null;
  const { enquiry: e, rolls } = b;
  const roll = (rollId != null ? rolls.find((r) => r.id === rollId) : null) ?? rolls[0] ?? null;
  const rollWords = roll ? [roll.roll_type, roll.position, roll.section, roll.coating, roll.other_spec, roll.repair_work].filter(Boolean).join(" ") : "";
  const text = [e.subject, rollWords, e.remarks, e.details_asked, e.client_message, b.mailText].filter(Boolean).join(" \n ");
  const p = parseEnquiryText(text, T);

  const kind = kindOfRoll(roll, e.enquiry_type);
  const loc = await resolveLocation(enquiryId).catch(() => ({ text: [e.address, e.city, e.state].filter(Boolean).join(", "), src: null as null, note: "" }));   // where the company is: the app / Tally address, else earlier quotations, else the web
  // the location is the enquiry's: when nothing is known for the company, the text already typed on another roller line of this enquiry is used
  const sibLoc = loc.src == null ? (await query<{ c: string }>("SELECT inputs->>'contact' AS c FROM enquiry_costings WHERE enquiry_id=$1::int AND COALESCE(inputs->>'contact','')<>'' ORDER BY updated_at DESC LIMIT 1", [enquiryId]).catch(() => []))[0]?.c ?? "" : "";
  const header: Header = {
    client: e.client ?? "", contact: [sibLoc ? "" : e.contact, sibLoc || loc.text].map((x) => (x ?? "").replace(/\s*\n\s*/g, ", ").replace(/[,\s]+$/, "").trim()).filter((x, k, all) => x && all.findIndex((y, j) => j !== k && y.toLowerCase().includes(x.toLowerCase()) && (y.length > x.length || j < k)) < 0).join(", "), enquiryNo: dateTxt(e.enquiry_date),
    salesManager: e.manager ?? "", drawingNo: roll?.drawing_no ?? "",
  };
  // roller line: the roller line's own words first, then the whole text
  let line: number | null = (rollWords ? matchLine(rollWords, T) : null) ?? matchLine(`${e.subject ?? ""} ${e.remarks ?? ""} ${e.client_message ?? ""}`, T) ?? p.line;
  // a press roll with no top / bottom / BDR word, but a rubber hardness (and thickness) the client or the drawing gave: the rate card line whose hardness range holds it is the roller line
  // (92 Shore A, 25 mm on a press roll is the BDR line, Ash Tech Press BD)
  if (line == null && roll?.hardness && /\bpress\b/i.test(`${rollWords} ${e.subject ?? ""}`)) {
    const hv = parseFloat((String(roll.hardness).match(/\d+(?:\.\d+)?/) ?? [""])[0]);
    const tv = parseFloat(String(roll.coating_thickness ?? ""));
    const fits = (rng: string | null, v: number) => { const m = (rng ?? "").match(/\d+(?:\.\d+)?/g)?.map(Number) ?? []; return m.length > 0 && v >= Math.min(...m) - 0.5 && v <= Math.max(...m) + 0.5; };
    if (Number.isFinite(hv)) {
      const k = T.rateCard.findIndex((r) => /press/i.test(r.roller) && fits(r.hardness, hv) && (!Number.isFinite(tv) || fits(r.thickness, tv)));
      if (k >= 0) line = k;
    }
  }
  // still no roller: the quotation already made for THIS enquiry says which roller line this roll is (its roller and coating), so the costing follows it
  if (line == null) {
    const qrow = await query<{ editor: { lines?: { roll_id?: number | null; roller?: string; coating?: string; textOnly?: boolean }[] } | null }>("SELECT editor FROM quotes WHERE enquiry_id=$1 AND NOT is_test AND editor IS NOT NULL ORDER BY revision DESC, id DESC LIMIT 1", [enquiryId]).catch(() => []);
    // the quotation rows that are rollers (a text row such as "OR" or "Option B" is not one), in the order the quotation has them
    const items = (qrow[0]?.editor?.lines ?? []).filter((x) => !x.textOnly);
    const pos = roll ? Math.max(0, rolls.findIndex((r) => r.id === roll.id)) : 0;
    let mine = items.find((x) => roll != null && x.roll_id === roll.id) ?? items[pos];
    if (!mine?.roller && roll) {   // no roller on its own row: the roll of the same size on this enquiry (the two options of one roller) carries it
      const sib = rolls.find((r) => r.id !== roll.id && r.dia === roll.dia && r.fl === roll.fl);
      const m2 = sib ? items.find((x) => x.roll_id === sib.id) : undefined;
      if (m2?.roller) mine = m2;
    }
    const nm = (x: string | undefined) => (x ?? "").trim().toLowerCase();
    if (mine?.roller) {
      const exact = T.rateCard.findIndex((x) => nm(x.roller) === nm(mine!.roller) && (!mine!.coating || nm(x.coating) === nm(mine!.coating)));
      const byRoller = T.rateCard.findIndex((x) => nm(x.roller) === nm(mine!.roller));
      line = exact >= 0 ? exact : byRoller >= 0 ? byRoller : null;
    }
  }
  const dia = roll?.dia ?? p.dia, fl = roll?.fl ?? p.fl;
  const typesText = `${e.jobwork_types ?? ""} ${roll?.repair_work ?? ""}`;
  const rc = /re-?coat|recoat|re-?rubber|re-?cover|recover/i.test(typesText) || p.recoat;
  const gr = /grind/i.test(typesText) || p.grind;
  const rp = /repair|shaft change|bearing/i.test(typesText) || p.repair;
  const option: JobOption | null = jobOptionFrom(rc, gr, rp);
  const thkGiven = roll?.coating_thickness ? upperEnd(String(roll.coating_thickness)) : p.coatThk;

  const newRoll: NewRollInput = {
    ...header, line, qty: roll?.qty ?? p.qty, dia, fl, coatThk: thkGiven, coatRate: null, rateUse: "Std",
    bearingNo: roll?.bearing_no ?? p.bearingNo, bearingCentre: roll?.bearing_centre ?? null, bearingHouse: null, sleeve: "",
    pipeMetal: metalOf(roll?.shell_material ?? null), hubMetal: "", shaftMetal: metalOf(roll?.shaft_material ?? null), shrinkHub: false, flanges: false,
    pipeThk: roll?.shell_thk ?? null, rawFinish: "", shaftOd: roll?.shaft_od ?? p.shaftOd, shaftLen: roll?.shaft_len ?? p.shaftLen, journalLens: roll?.journal_lens ?? "",
    marginPct: 40, sleeveCost: null, otherWhat: p.otherWhat, otherAmount: null, rulesV: 2,
  };
  const jobWork: JobWorkInput = {
    ...header, line, qty: roll?.qty ?? p.qty, dia, fl, coatThk: thkGiven, cambering: roll?.camber ?? p.cambering, option, text,
    coatRate: null, coatUse: "Std", grindKey: null, grindRate: null, grindUse: "Std", repairKey: null, repairRate: null, repairUse: "Std", sides: p.sides, otherRepair: null,
  };
  const bits: string[] = [`Client: ${header.client}`, `Work: ${kind === "new_roll" ? "New roller" : "Job work"}`];
  if (loc.src && loc.src !== "tally") bits.push(`Location ${loc.note}`);
  if (line != null) bits.push(`Roller line: ${T.rateCard[line].roller} | ${T.rateCard[line].coating}`);
  if (dia != null) bits.push(`Size: ${dia} x ${fl ?? "NA"} mm`);
  if (kind === "job_work" && option != null) bits.push(`Job work: option ${option + 1}`);
  // where each value on the sheet came from: the drawing, the client's message, the sales manager's own (verbal) message, or just "enquiry" when it was not recorded
  const msgLabel = /verbal|phone|walk|visit|reference/i.test(e.source ?? "") ? "sales mgr" : "client";
  const fst = (roll?.field_status ?? {}) as Record<string, string>;
  const sources: Record<string, string> = { client: "enquiry", enquiryNo: "enquiry", salesManager: "enquiry" };
  if (e.contact || e.address || e.city || e.state) sources.contact = "enquiry";
  const rr = (roll ?? {}) as unknown as Record<string, unknown>;
  for (const [col, key] of [["roll_type", "line"], ["coating", "line"], ["dia", "dia"], ["fl", "fl"], ["qty", "qty"], ["coating_thickness", "coatThk"], ["bearing_no", "bearingNo"], ["bearing_centre", "bearingCentre"], ["shaft_od", "shaftOd"], ["shaft_len", "shaftLen"], ["shell_material", "pipeMetal"], ["shaft_material", "shaftMetal"], ["shell_thk", "pipeThk"], ["drawing_no", "drawingNo"], ["camber", "cambering"]] as [string, string][]) {
    const v = rr[col]; if (v == null || String(v).trim() === "") continue;
    const s = fst["src:" + col]; sources[key] = s === "drawing" ? "drawing" : s === "message" ? msgLabel : sources[key] === "drawing" ? "drawing" : "enquiry";
  }
  return { sources, enquiry: e, roll, rolls, kind, text, newRoll, jobWork, pickedNote: bits.join("  |  ") };
}
