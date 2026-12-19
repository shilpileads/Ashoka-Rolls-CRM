"use server";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { one, run } from "./db";
import { applyAssignedDate } from "./assignDate";
import { refLabel } from "./clientRef";
import { insertRollsFromForm } from "./rollRead";
import { findClient } from "./clientMatch";
import { addAddress } from "./addresses";

const s = (f: FormData, k: string) => { const v = f.get(k); return typeof v === "string" && v.trim() !== "" ? v.trim() : null; };
const n = (f: FormData, k: string) => { const v = s(f, k); const x = v === null ? NaN : parseInt(v, 10); return Number.isFinite(x) ? x : null; };
const fyOf = (d: Date) => { const y = d.getFullYear(); const st = d.getMonth() >= 3 ? y : y - 1; return { label: `${String(st % 100).padStart(2, "0")}-${String((st + 1) % 100).padStart(2, "0")}`, long: `${st}-${String((st + 1) % 100).padStart(2, "0")}` }; };

/** An enquiry typed in by hand (a call, WhatsApp, a visit, a pasted email), with the same roll form and drawing reading as the mail draft. */
export async function createManualEnquiry(f: FormData) {
  let clientId = n(f, "client_id");
  const newName = s(f, "new_client_name");
  if (!clientId) {
    if (!newName) redirect("/enquiries/new?err=" + encodeURIComponent("Type the company name."));
    const ex = await findClient(newName, null);
    clientId = ex?.id ?? (await one<{ id: number }>("INSERT INTO clients (name, customer_type, market_type, name_ok) VALUES ($1,'New Prospect','Domestic',true) RETURNING id", [newName]))!.id;
  }
  let contactId: number | null = null;
  const pickedIds = f.getAll("contact_ids").map((x) => parseInt(String(x), 10)).filter((x) => Number.isFinite(x));
  if (pickedIds.length) { const ok = await one<{ id: number }>("SELECT id FROM contacts WHERE id=$1 AND client_id=$2", [pickedIds[0], clientId]); if (ok) contactId = ok.id; }
  const cName = s(f, "contact_name"), cMail = s(f, "contact_email")?.toLowerCase(), cPhone = s(f, "contact_phone");
  if (cName || cMail) {
    const ex = cMail ? await one<{ id: number }>("SELECT id FROM contacts WHERE client_id=$1 AND lower(email)=$2 LIMIT 1", [clientId, cMail]) : undefined;
    const typedId = ex?.id ?? (await one<{ id: number }>("INSERT INTO contacts (client_id, name, email, phone, is_primary) VALUES ($1,$2,$3,$4,false) RETURNING id", [clientId, cName, cMail ?? null, cPhone]))!.id;
    if (contactId === null) contactId = typedId; else pickedIds.push(typedId);
  }
  const mgr = n(f, "sales_manager_id") ?? (await one<{ m: number | null }>("SELECT sales_manager_id AS m FROM enquiries WHERE client_id=$1 AND sales_manager_id IS NOT NULL AND duplicate_of IS NULL ORDER BY enquiry_date DESC, id DESC LIMIT 1", [clientId]))?.m ?? null;
  const type = s(f, "work") === "new_roll" ? "new_roll" : "jobwork";
  const kindRaw = s(f, "work_kind_new") ?? s(f, "work_kind");
  const kind = kindRaw && kindRaw !== "__add__" ? kindRaw : null;
  const dateIn = s(f, "enquiry_date");
  const when = dateIn && /^\d{4}-\d{2}-\d{2}$/.test(dateIn) ? new Date(dateIn + "T09:00:00") : new Date();
  const fy = fyOf(when);
  const prefix = `${type === "new_roll" ? "NR" : "JW"}-${fy.label}/`;
  const cnt = await one<{ n: number }>("SELECT COALESCE(max(substring(ref from '[0-9]+$')::int), 0)::int AS n FROM enquiries WHERE ref LIKE $1", [prefix + "%"]);
  const cnt2 = await one<{ n: number }>("SELECT COALESCE(max(substring(enquiry_no from '[0-9]+$')::int), 0)::int AS n FROM enquiries WHERE enquiry_no LIKE $1", [`AR/ENQ/${fy.long}/%`]);
  const pasted = s(f, "pasted_text");
  // there is no subject box: it is the first line of what was pasted, or made from the rollers
  const rollNames: string[] = [];
  for (const [k, v] of f.entries()) {
    if (typeof v !== "string") continue;
    const m = /^(r\d+_)roller$/.exec(k);
    if (m) { const nm = v === "__add__" ? String(f.get(m[1] + "roller_new") ?? "") : v; if (nm.trim()) rollNames.push(nm.trim()); }
  }
  const madeSubject = rollNames.length ? `${kind ?? (type === "new_roll" ? "New roll" : "Enquiry")}: ${rollNames.slice(0, 3).join(", ")}${rollNames.length > 3 ? ` +${rollNames.length - 3} more` : ""}` : "Enquiry";
  const subject = (pasted?.split("\n").find((l) => l.trim())?.trim() ?? s(f, "subject") ?? madeSubject).slice(0, 300);
  const e = (await one<{ id: number }>(
    `INSERT INTO enquiries (enquiry_no, ref, client_id, contact_id, enquiry_date, received_at, source, enquiry_type, subject, sales_manager_id, stage, status, client_ref, remarks)
     VALUES ($1,$2,$3,$4,$5::date,$6,$7,$8,$9,$10,'enquiry','open',$11,$12) RETURNING id`,
    [`AR/ENQ/${fy.long}/${String((cnt2?.n ?? 0) + 1).padStart(4, "0")}`, `${prefix}${String((cnt?.n ?? 0) + 1).padStart(4, "0")}`, clientId, contactId, when.toISOString().slice(0, 10), when.toISOString(),
     s(f, "source") ?? "Manual", type, subject, mgr, s(f, "client_ref") ?? refLabel(subject), pasted ? `Request as received:\n${pasted.slice(0, 6000)}` : null]))!.id;
  await applyAssignedDate(e, f);
  {
    const sel = s(f, "address_id");
    let addressId = sel && sel !== "new" && sel !== "0" ? parseInt(sel, 10) : null;
    const na = s(f, "new_address"), nc = s(f, "new_city"), ns = s(f, "new_state");
    if (na || nc) addressId = await addAddress(clientId, na, nc, ns);
    else if (sel === "0") { const l = (await one<{ id: number }>("SELECT id FROM client_addresses WHERE client_id=$1 ORDER BY id LIMIT 1", [clientId])); addressId = l?.id ?? null; }
    if (addressId) await run("UPDATE enquiries SET address_id=$2 WHERE id=$1", [e, addressId]);
  }
  if (contactId) await run("INSERT INTO enquiry_contacts (enquiry_id, contact_id, role) VALUES ($1,$2,'sender') ON CONFLICT DO NOTHING", [e, contactId]);
  for (const pid of pickedIds.slice(contactId === pickedIds[0] ? 1 : 0)) await run("INSERT INTO enquiry_contacts (enquiry_id, contact_id, role) SELECT $1::int,id,'cc' FROM contacts WHERE id=$2::int AND client_id=$3::int ON CONFLICT DO NOTHING", [e, pid, clientId]);
  await insertRollsFromForm(e, f, type, kind ?? "");
  const th = s(f, "terms_hint");
  if (th) { try { JSON.parse(th); await run("UPDATE enquiries SET terms_hint=$2::jsonb WHERE id=$1", [e, th]); } catch { /* not valid: ignore */ } }
  if (type === "jobwork" && kind) await run("UPDATE enquiries SET jobwork_types=$2 WHERE id=$1", [e, kind]);
  // the files that came with it
  const nf = parseInt(String(f.get("file_count") ?? "0"), 10) || 0;
  for (let i = 0; i < nf; i++) {
    const p = s(f, `file_${i}_path`), name = s(f, `file_${i}_name`);
    if (!p || !name) continue;
    const kindDoc = /\.(pdf|dwg|dxf|png|jpe?g)$/i.test(name) ? "drawing" : "enquiry";
    await run("INSERT INTO documents (enquiry_id, client_id, kind, name, url) VALUES ($1,$2,$3,$4,$5)", [e, clientId, kindDoc, name, "file:///" + p.replace(/\\/g, "/")]);
  }
  await run("INSERT INTO activity (enquiry_id, action, detail) VALUES ($1,'Enquiry created by hand',$2)", [e, `${s(f, "source") ?? "Manual"}: ${subject.slice(0, 100)}`]);
  revalidatePath("/", "layout");
  redirect(s(f, "next") === "quote" ? `/enquiries/${e}/quote` : `/enquiries/${e}`);
}
