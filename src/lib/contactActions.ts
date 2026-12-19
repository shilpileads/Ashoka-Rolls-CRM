"use server";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { one, run } from "./db";

const t = (f: FormData, k: string) => { const v = String(f.get(k) ?? "").trim(); return v || null; };

/**
 * Adds a person to a company (and, when an enquiry is given, to that enquiry). The same email is never added twice: a person already on the company only gets
 * the boxes that were empty filled in. Used from the company page, the enquiry page and each mail.
 */
export async function addContact(f: FormData) {
  let clientId = parseInt(String(f.get("client_id") ?? ""), 10);
  const enquiryId = parseInt(String(f.get("enquiry_id") ?? ""), 10);
  if (!Number.isFinite(clientId) && Number.isFinite(enquiryId)) clientId = (await one<{ c: number }>("SELECT client_id AS c FROM enquiries WHERE id=$1", [enquiryId]))?.c ?? NaN;
  const back = String(f.get("back") ?? "");
  const name = t(f, "name"), designation = t(f, "designation"), phone = t(f, "phone"), email = t(f, "email")?.toLowerCase() ?? null, email2 = t(f, "email2")?.toLowerCase() ?? null, phone2 = t(f, "phone2");
  if (Number.isFinite(clientId) && (name || email)) {
    const ex = email ? await one<{ id: number }>("SELECT id FROM contacts WHERE client_id=$1 AND lower(email)=$2 LIMIT 1", [clientId, email]) : null;
    let id = ex?.id;
    if (id) await run("UPDATE contacts SET name=COALESCE(NULLIF(name,''),$2), designation=COALESCE(NULLIF(designation,''),$3), phone=COALESCE(NULLIF(phone,''),$4), email2=COALESCE(NULLIF(email2,''),$5), phone2=COALESCE(NULLIF(phone2,''),$6) WHERE id=$1", [id, name, designation, phone, email2, phone2]);
    else id = (await one<{ id: number }>("INSERT INTO contacts (client_id, name, designation, email, phone, email2, phone2, is_primary) VALUES ($1,$2,$3,$4,$5,$6,$7,false) RETURNING id", [clientId, name, designation, email, phone, email2, phone2]))!.id;
    if (Number.isFinite(enquiryId)) await run("INSERT INTO enquiry_contacts (enquiry_id, contact_id, role) VALUES ($1,$2,'cc') ON CONFLICT DO NOTHING", [enquiryId, id]);
  }
  revalidatePath("/", "layout");
  redirect(back.startsWith("/") && !back.startsWith("//") ? back : Number.isFinite(clientId) ? `/clients/${clientId}` : "/clients");
}
