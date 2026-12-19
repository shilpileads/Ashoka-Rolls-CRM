"use server";
import { redirect } from "next/navigation";
import { run } from "./db";

const ids = (f: FormData, k: string) => f.getAll(k).map((x) => parseInt(String(x), 10)).filter((x) => Number.isFinite(x));

/** Quote went out but the request itself isn't on file. The enquiry date becomes the first quotation date. */
export async function markQuoteOnly(f: FormData) {
  let pick = ids(f, "pick");
  if (f.get("all") === "1") pick = ids(f, "shown");
  if (pick.length) {
    await run(
      `UPDATE enquiries e SET no_enquiry_on_file=true,
         enquiry_date = COALESCE((SELECT min(q.quote_date) FROM quotes q WHERE q.enquiry_id=e.id), e.enquiry_date)
       WHERE e.id = ANY($1::int[])`, [pick]);
  }
  redirect("/review");
}

/** A company is a Tally client only if it came in from a Tally import (the current Ashoka Rolls LLP books or the old Ashoka Rubber Rolls). An order or a bill does not make it one, so this changes nothing. */
export async function makeClients(f: FormData) {
  void f;
  redirect("/review");
}

/** Companies that turned out to be junk (a web domain, a greeting, a promoter): hidden everywhere with their enquiries, recoverable. */
export async function hideCompanies(f: FormData) {
  const pick = ids(f, "pick");
  if (pick.length) await run("UPDATE clients SET hidden=true, manual_hidden=true WHERE id = ANY($1::int[])", [pick]);
  redirect("/info-import?v=companies");
}

/** One company on the "Check leads" page: make it a client, keep it as a lead (checked), or hide it as not a customer. */
export async function markLead(f: FormData) {
  const id = parseInt(String(f.get("id")), 10);
  const op = String(f.get("op") ?? "");
  if (Number.isFinite(id)) {
    if (op === "client") await run("UPDATE clients SET lead_checked=true WHERE id=$1", [id]); // being a Tally client comes only from the Tally import
    if (op === "unclient") await run("UPDATE clients SET in_tally=false, lead_checked=true WHERE id=$1", [id]);
    if (op === "keep") await run("UPDATE clients SET lead_checked=true WHERE id=$1", [id]);
    if (op === "hide") await run("UPDATE clients SET hidden=true, manual_hidden=true, lead_checked=true WHERE id=$1", [id]);
  }
  const back = String(f.get("back") ?? "/leads-check");
  redirect(back.startsWith("/") && !back.startsWith("//") ? back : "/leads-check");
}

/** Hides every unchecked lead the mail reading judged "not a customer", except any company that has a quotation or PO on file. */
export async function hideAiNot() {
  await run(
    `UPDATE clients c SET hidden=true, manual_hidden=true, lead_checked=true
     WHERE NOT c.hidden AND NOT c.in_tally AND NOT c.lead_checked AND c.ai_verdict='not'
       AND NOT EXISTS (SELECT 1 FROM quotes q JOIN enquiries e ON e.id=q.enquiry_id WHERE e.client_id=c.id)
       AND NOT EXISTS (SELECT 1 FROM purchase_orders p JOIN enquiries e ON e.id=p.enquiry_id WHERE e.client_id=c.id)`);
  redirect("/leads-check?f=ai_not");
}

/** Two records of one request: everything moves onto the one kept; the other is hidden as its duplicate. */
export async function mergeEnquiries(f: FormData) {
  const keep = parseInt(String(f.get("keep")), 10), drop = parseInt(String(f.get("drop")), 10);
  if (Number.isFinite(keep) && Number.isFinite(drop) && keep !== drop) {
    for (const t of ["quotes", "purchase_orders", "proforma_invoices", "invoices", "payments", "documents", "emails", "activity"]) {
      await run(`UPDATE ${t} SET enquiry_id=$1 WHERE enquiry_id=$2`, [keep, drop]);
    }
    await run("UPDATE enquiries SET duplicate_of=$1 WHERE id=$2", [keep, drop]);
  }
  redirect("/review");
}
