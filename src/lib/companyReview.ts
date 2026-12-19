"use server";
import { revalidatePath } from "next/cache";
import { one, query, run } from "./db";
import { clearCache } from "./cache";

let ready: Promise<void> | null = null;
/** Adds the "reviewed" mark the first time (the schema does not know it yet). */
export async function ensureReviewColumn(): Promise<void> {
  await (ready ??= run("ALTER TABLE clients ADD COLUMN IF NOT EXISTS reviewed boolean NOT NULL DEFAULT false").catch((e) => { ready = null; throw e; }));
}

/** "Keep": a person looked at this company and its journey and it stays. */
export async function keepCompany(f: FormData) {
  const id = parseInt(String(f.get("id")), 10);
  if (!Number.isFinite(id)) return;
  await ensureReviewColumn();
  await run("UPDATE clients SET reviewed=true WHERE id=$1", [id]);
  clearCache(); revalidatePath("/", "layout");
}

/** "Remove": the company is hidden and its enquiries go to the bin (nothing is erased; the Bin page restores them). Companies with invoices or in Tally are refused. */
export async function removeCompany(f: FormData) {
  const id = parseInt(String(f.get("id")), 10);
  if (!Number.isFinite(id)) return;
  const c = await one<{ in_tally: boolean; inv: number }>("SELECT c.in_tally, (SELECT count(*) FROM invoices i JOIN enquiries e ON e.id=i.enquiry_id WHERE e.client_id=c.id)::int AS inv FROM clients c WHERE c.id=$1", [id]);
  if (!c || c.in_tally || c.inv > 0) return;
  const enqs = await query<{ id: number }>("SELECT id FROM enquiries WHERE client_id=$1 AND binned_at IS NULL", [id]);
  for (const e of enqs) await run("UPDATE enquiries SET duplicate_of=id, binned_at=now() WHERE id=$1", [e.id]);
  await run("UPDATE emails SET inbox_status='dismissed' WHERE client_id=$1 AND inbox_status IN ('new','reply','triage')", [id]);
  await run("UPDATE clients SET hidden=true, not_a_company=true, manual_hidden=true WHERE id=$1", [id]);
  clearCache(); revalidatePath("/", "layout");
}
