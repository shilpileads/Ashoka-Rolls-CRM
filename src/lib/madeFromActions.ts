"use server";
import { revalidatePath } from "next/cache";
import { one, run } from "./db";
import { actingUser } from "./session";
import { madeFromText, type MadeFrom } from "./madeFrom";

/** Sets how a quotation was made. Touches nothing else: its price, approval and sent state stay as they are. */
export async function setMadeFrom(quoteId: number, v: MadeFrom) {
  const q = await one<{ enquiry_id: number; quote_no: string }>("SELECT enquiry_id, quote_no FROM quotes WHERE id=$1", [quoteId]);
  if (!q || (v !== "costing" && v !== "direct")) return { ok: false };
  await run("UPDATE quotes SET made_from=$2 WHERE id=$1", [quoteId, v]);
  await run("INSERT INTO activity (enquiry_id, by_user, action, detail) VALUES ($1,$2,'How the quotation was made',$3)", [q.enquiry_id, (await actingUser()).me?.id ?? null, `${q.quote_no}: ${madeFromText(v)}`]);
  revalidatePath(`/enquiries/${q.enquiry_id}`);
  return { ok: true };
}
