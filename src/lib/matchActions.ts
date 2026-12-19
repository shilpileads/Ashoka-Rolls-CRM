"use server";
import { revalidatePath } from "next/cache";
import { one, run } from "./db";

/** A person picked the right enquiry for an invoice or PO: do the move, remember it, close the other suggestions. */
export async function confirmSuggestion(id: number) {
  const s = await one<{ kind: string; subject_id: number; candidate_id: number }>("SELECT kind, subject_id, candidate_id FROM match_suggestions WHERE id=$1", [id]);
  if (!s) return;
  if (s.kind === "invoice") {
    const was = (await one<{ enquiry_id: number }>("SELECT enquiry_id FROM invoices WHERE id=$1", [s.subject_id]))?.enquiry_id ?? null;
    await run("UPDATE invoices SET enquiry_id=$2 WHERE id=$1", [s.subject_id, s.candidate_id]);
    await run("UPDATE payments SET enquiry_id=$2 WHERE invoice_id=$1", [s.subject_id, s.candidate_id]);
    await run("INSERT INTO match_log (kind, subject_id, was, now, reason) VALUES ('invoice',$1,$2,$3,'confirmed by a person')", [s.subject_id, was, s.candidate_id]);
  } else if (s.kind === "po") {
    const was = (await one<{ enquiry_id: number }>("SELECT enquiry_id FROM purchase_orders WHERE id=$1", [s.subject_id]))?.enquiry_id ?? null;
    await run("UPDATE purchase_orders SET enquiry_id=$2 WHERE id=$1", [s.subject_id, s.candidate_id]);
    if (was) await run("UPDATE emails SET enquiry_id=$2 WHERE enquiry_id=$1 AND classification='po'", [was, s.candidate_id]);
    await run("INSERT INTO match_log (kind, subject_id, was, now, reason) VALUES ('po',$1,$2,$3,'confirmed by a person')", [s.subject_id, was, s.candidate_id]);
  }
  await run("UPDATE match_suggestions SET status=CASE WHEN id=$3 THEN 'confirmed' ELSE 'rejected' END WHERE kind=$1 AND subject_id=$2", [s.kind, s.subject_id, id]);
  revalidatePath("/match"); revalidatePath("/", "layout");
}

export async function rejectSubject(kind: string, subjectId: number) {
  await run("UPDATE match_suggestions SET status='rejected' WHERE kind=$1 AND subject_id=$2", [kind, subjectId]);
  revalidatePath("/match"); revalidatePath("/", "layout");
}
