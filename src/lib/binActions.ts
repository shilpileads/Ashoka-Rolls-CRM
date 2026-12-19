"use server";
import { revalidatePath } from "next/cache";
import { one, run } from "./db";
import { clearCache } from "./cache";
import { removeQuotesOfEnquiries } from "./quoteNo";

/** Puts an enquiry in the bin: hidden everywhere (the same hiding the duplicate clean-up uses), nothing is erased, Restore brings it back. */
export async function binEnquiry(id: number): Promise<{ error?: string }> {
  if (!Number.isFinite(id)) return { error: "No enquiry" };
  const e = await one<{ enquiry_no: string }>("SELECT enquiry_no FROM enquiries WHERE id=$1", [id]);
  if (!e) return { error: "Not found" };
  await run("UPDATE enquiries SET duplicate_of=id, binned_at=now() WHERE id=$1", [id]);
  await removeQuotesOfEnquiries([id]);   // its quotations go with it
  await run("INSERT INTO activity (enquiry_id, action, detail) VALUES ($1,$2,$3)", [id, "Moved to the bin", e.enquiry_no]).catch(() => undefined);
  clearCache();
  revalidatePath("/", "layout");
  return {};
}

export async function restoreEnquiry(id: number) {
  await run("UPDATE enquiries SET duplicate_of=NULL, binned_at=NULL WHERE id=$1", [id]);
  clearCache();
  revalidatePath("/", "layout");
  revalidatePath("/bin");
}
