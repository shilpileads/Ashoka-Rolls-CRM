// Costing every roller line of an enquiry in one go, and copying one line's costing to another. Both only ever SAVE drafts: approval stays a person's decision.
import { readSavedEnquiry } from "../enquiryReader";
import { run } from "../db";
import { getCosting, loadTables, saveCosting } from "./store";
import { kindOfRoll, loadEnquiryBits, pickFromEnquiry } from "./fromEnquiry";

/** Costs every line that has no costing yet from the saved enquiry and its drawings. A line that already has one (draft or approved) is left exactly as it is. */
export async function costAllLines(enquiryId: number, userId: number | null) {
  await readSavedEnquiry(enquiryId).catch(() => undefined);
  const { tables } = await loadTables();
  const b = await loadEnquiryBits(enquiryId);
  if (!b) throw new Error("Enquiry not found");
  let made = 0, kept = 0, na = 0;
  for (const r of b.rolls) {
    const kind = kindOfRoll(r, b.enquiry.enquiry_type);
    const have = await getCosting(enquiryId, r.id);
    if (have && have.kind === kind) { kept++; continue; }
    const p = await pickFromEnquiry(enquiryId, r.id, tables);
    if (!p) continue;
    const res = await saveCosting({ enquiryId, rollId: r.id, kind, inputs: kind === "new_roll" ? p.newRoll : p.jobWork, typed: [], userId });
    made++; if (res.total == null) na++;
  }
  return { lines: b.rolls.length, made, kept, still_na: na };
}

/** Copies the costing of one line to another line of the same enquiry. The target keeps its own size, quantity and drawing; everything else (type of work, rates, metals, shaft, what was typed) comes from the source. */
export async function copyCosting(enquiryId: number, toRoll: number, fromRoll: number, userId: number | null) {
  if (toRoll === fromRoll) throw new Error("Pick a different line to copy from");
  const src = await getCosting(enquiryId, fromRoll);
  if (!src) throw new Error("That line has no costing yet");
  const { tables } = await loadTables();
  const own = await pickFromEnquiry(enquiryId, toRoll, tables);
  if (!own || own.roll?.id !== toRoll) throw new Error("Line not found");
  const mine = src.kind === "new_roll" ? own.newRoll : own.jobWork;
  const inputs = { ...src.inputs, qty: mine.qty, dia: mine.dia, fl: mine.fl, drawingNo: mine.drawingNo };
  const typed = src.typed.filter((k) => !["qty", "dia", "fl", "drawingNo"].includes(k));
  await run("UPDATE enquiry_rolls SET work_kind=$3 WHERE id=$2 AND enquiry_id=$1", [enquiryId, toRoll, src.kind]);
  const res = await saveCosting({ enquiryId, rollId: toRoll, kind: src.kind, inputs: inputs as typeof src.inputs, typed, userId });
  return { total: res.total };
}
