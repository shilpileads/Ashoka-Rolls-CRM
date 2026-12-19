// A purchase order from a company (or for an order) that is not in the app yet: the company and its enquiry are made from the PO.
import { run } from "./db";
import { jobKinds } from "./workTypes";
import { makePiFirstEnquiry } from "./uploadedPi";
import { addPeople, EMAIL } from "./docPeople";

/** `f` is the PO form as sent by the upload page. The company is found by its name, or added. */
export async function enquiryFromPo(f: FormData, company: string, userId: number | null): Promise<{ enquiryId: number; clientId: number; clientCreated: boolean }> {
  const txt = (k: string) => { const v = f.get(k); return typeof v === "string" && v.trim() ? v.trim() : null; };
  let rows: Record<string, unknown>[] = [];
  try { const raw = JSON.parse(String(f.get("lines_json") ?? "[]")); if (Array.isArray(raw)) rows = raw.slice(0, 60); } catch { rows = []; }
  const t = (v: unknown) => String(v ?? "").trim();
  const n = (v: unknown) => { const x = parseFloat(t(v).replace(/,/g, "")); return Number.isFinite(x) ? x : null; };
  rows = rows.filter((x) => t(x.roller) || t(x.description));
  const work = f.get("new_type") === "new_roll" ? "new_roll" as const : "job_work" as const;
  const kinds = work === "job_work" ? jobKinds(rows.map((x) => t(x.work) ?? "")) : "";
  const names = [...new Set(rows.map((x) => t(x.roller) || t(x.description).slice(0, 60)))].join(", ");
  const via = txt("received_via");
  const made = await makePiFirstEnquiry({
    company, address: txt("bill_address") ?? undefined, work, kinds, managerId: parseInt(txt("manager_id") ?? "", 10) || null, userId, date: txt("po_date") ?? "",
    source: via === "whatsapp" ? "WhatsApp" : via === "post" ? "Visit" : "Email", subject: names ? `${kinds || "Order"}: ${names}` : `Order on PO ${txt("po_no") ?? ""}`.trim(),
    stage: "po", activity: "Enquiry made from a PO", note: "The purchase order came first. There was no enquiry or quotation on file.",
  });
  let ln = 0;
  for (const x of rows) {
    ln++;
    await run("INSERT INTO enquiry_rolls (enquiry_id, line_no, roll_type, qty, dia, fl, price_each, other_spec) VALUES ($1,$2,$3,$4,$5,$6,$7,$8)",
      [made.enquiryId, ln, t(x.roller) || t(x.description).slice(0, 90), n(x.qty) ?? 1, n(x.dia), n(x.fl), n(x.rate), t(x.work) || null]);
  }
  // what the company does not have yet comes from the PO; the contact named on it is kept for the mails
  await run("UPDATE clients SET gst_no=COALESCE(NULLIF(gst_no,''),$2) WHERE id=$1", [made.clientId, txt("gst_no")?.toUpperCase() ?? null]);
  const c = txt("contact");
  if (c) {
    const email = c.match(EMAIL)?.[0] ?? "", phone = /\+?\d[\d \-]{8,}\d/.exec(c.replace(email, ""))?.[0] ?? "";
    const person = c.replace(email, " ").replace(phone, " ").replace(/\b(mob(ile)?|phone|ph|e-?mail|contact)\b\.?(\s*no\.?)?/gi, " ").replace(/[,;:|()\[\]\/<>\-]+/g, " ").replace(/\s+/g, " ").trim().slice(0, 80);
    const got = await addPeople(made.clientId, made.enquiryId, [{ name: person, designation: "", email, phone, add: true, saved: null }], "po");
    if (got[0]) await run("UPDATE enquiries SET contact_id=$2 WHERE id=$1 AND contact_id IS NULL", [made.enquiryId, got[0].id]);
  }
  return made;
}
