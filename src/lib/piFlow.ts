"use server";
// The steps of a proforma invoice, the same as for a quotation: send to the sales manager and the MD on WhatsApp, the MD's OK, then the mail to the client.
import { redirect } from "next/navigation";
import { one, query, run } from "./db";
import { actingUser } from "./session";

const str = (f: FormData, k: string) => { const v = f.get(k); return typeof v === "string" && v.trim() ? v.trim() : null; };
const uid = async () => (await actingUser()).me?.id ?? null;
async function log(enquiryId: number, action: string, detail?: string) {
  await run("INSERT INTO activity (enquiry_id, by_user, action, detail) VALUES ($1,$2,$3,$4)", [enquiryId, await uid(), action, detail ?? null]);
  const { syncEnquiry } = await import("./journeySync");
  await syncEnquiry(enquiryId).catch(() => undefined);
}
const mdUser = () => one<{ id: number; name: string }>("SELECT id, name FROM app_users WHERE role='admin' AND active ORDER BY (name ILIKE 'mohit%') DESC, id LIMIT 1");
const piOf = (id: number) => one<{ enquiry_id: number; pi_no: string | null; revision: number }>("SELECT enquiry_id, pi_no, revision FROM proforma_invoices WHERE id=$1", [id]);

export async function piShareToken(id: number): Promise<string | null> {
  const p = await one<{ share_token: string | null }>("SELECT share_token FROM proforma_invoices WHERE id=$1", [id]);
  if (!p) return null;
  if (p.share_token) return p.share_token;
  const t = (await import("node:crypto")).randomBytes(15).toString("base64url");
  await run("UPDATE proforma_invoices SET share_token=$2 WHERE id=$1", [id, t]);
  return t;
}

/** The message for the MD / the sales manager was opened on WhatsApp: recorded in the steps. */
export async function piShare(id: number, targets: ("md" | "mgr")[]) {
  const p = await piOf(id); if (!p) return;
  if (targets.includes("md")) { await run("UPDATE proforma_invoices SET md_shared_at=now() WHERE id=$1", [id]); await log(p.enquiry_id, "PI sent to MD on WhatsApp for approval", p.pi_no ?? ""); }
  if (targets.includes("mgr")) { await run("UPDATE proforma_invoices SET mgr_shared_at=now(), handed_at=COALESCE(handed_at, now()) WHERE id=$1", [id]); await log(p.enquiry_id, "PI sent to the sales manager on WhatsApp", p.pi_no ?? ""); }
}

export async function piWhatsApp(id: number, who: "md" | "mgr", link: string): Promise<string> {
  const { piWaText } = await import("./piMail");
  return piWaText(id, who, link);
}

/** The MD said OK (WhatsApp, in person, phone). */
export async function piApprove(f: FormData) {
  const id = parseInt(str(f, "id") ?? "", 10);
  const p = await piOf(id); if (!p) throw new Error("PI not found");
  const md = await mdUser();
  const via = str(f, "via") ?? "whatsapp";
  await run("UPDATE proforma_invoices SET approved_by=$2, approved_at=COALESCE(approved_at, now()), md_ok_via=$3 WHERE id=$1", [id, md?.id ?? null, via]);
  await log(p.enquiry_id, `PI approved by ${md?.name ?? "MD"} (${via === "whatsapp" ? "on WhatsApp" : via === "phone" ? "on the phone" : "in person"})`, p.pi_no ?? "");
  redirect(str(f, "back") ?? `/pi/${id}`);
}

/** Done outside the app (a phone, someone's own mailbox): record it, with the day it really happened. */
export async function piMarkDone(id: number, what: "md" | "mgr" | "client", via: string, day?: string): Promise<{ error?: string }> {
  const p = await piOf(id); if (!p) return { error: "PI not found" };
  const when = day && /^\d{4}-\d{2}-\d{2}$/.test(day) ? `${day} 12:00:00+05:30` : null;
  if (what === "md") { await run("UPDATE proforma_invoices SET md_shared_at=COALESCE($2::timestamptz, now()) WHERE id=$1", [id, when]); await log(p.enquiry_id, "PI sent to the MD (outside the app, marked by hand)", p.pi_no ?? ""); }
  else if (what === "mgr") { await run("UPDATE proforma_invoices SET mgr_shared_at=COALESCE($2::timestamptz, now()), handed_at=COALESCE(handed_at, COALESCE($2::timestamptz, now())) WHERE id=$1", [id, when]); await log(p.enquiry_id, "PI sent to the sales manager (outside the app, marked by hand)", p.pi_no ?? ""); }
  else {
    const v = ["whatsapp", "email", "hand", "manager_whatsapp", "manager_email", "manager_other", "manual"].includes(via) ? via : "manual";
    await run("UPDATE proforma_invoices SET sent_at=COALESCE($2::timestamptz, now()), sent_on=COALESCE($2::timestamptz, now())::date, sent_via=$3 WHERE id=$1", [id, when, v]);
    await run("UPDATE enquiries SET stage=CASE WHEN stage IN ('enquiry','quoted','revised','po') THEN 'pi' ELSE stage END WHERE id=$1", [p.enquiry_id]);
    await log(p.enquiry_id, `PI sent to the client (${v.replace(/_/g, " ")}, marked by hand)`, p.pi_no ?? "");
  }
  return {};
}

/** Mails the PI PDF from marketing@ to the client. Only after the MD's OK. */
export async function sendPi(f: FormData) {
  const id = parseInt(str(f, "id") ?? "", 10);
  const back = str(f, "back") ?? `/pi/${id}`;
  const bad = (m: string): never => redirect(`${back}${back.includes("?") ? "&" : "?"}err=${encodeURIComponent(m)}`);
  const p = await one<{ enquiry_id: number; pi_no: string | null; revision: number; approved_at: string | null }>("SELECT enquiry_id, pi_no, revision, approved_at::text AS approved_at FROM proforma_invoices WHERE id=$1", [id]);
  if (!p) throw new Error("PI not found");
  if (!p.approved_at) bad("The MD has to approve the PI first.");
  const toList: string[] = [], ccList: string[] = [];
  const picked: { id: number; as: string }[] = [];
  for (const [k, v] of f.entries()) if (/^r_\d+$/.test(k) && (v === "to" || v === "cc")) picked.push({ id: parseInt(k.slice(2), 10), as: v });
  if (picked.length) {
    const rows = await query<{ id: number; email: string }>("SELECT id, email FROM contacts WHERE id = ANY($1::int[]) AND email IS NOT NULL", [picked.map((x) => x.id)]);
    for (const x of picked) { const em = rows.find((r) => r.id === x.id)?.email?.trim(); if (em) (x.as === "to" ? toList : ccList).push(em); }
  }
  const split = (v: string | null) => (v ?? "").split(/[,;\s]+/).map((x) => x.trim()).filter((x) => x.includes("@"));
  toList.push(...split(str(f, "to"))); ccList.push(...split(str(f, "cc")));
  const uniq = (a: string[]) => a.filter((x, i) => a.findIndex((y) => y.toLowerCase() === x.toLowerCase()) === i);
  const toU = uniq(toList), ccU = uniq(ccList).filter((x) => !toU.some((t) => t.toLowerCase() === x.toLowerCase()));
  if (!toU.length) bad("Pick at least one person to send it to.");
  const to = toU.join(", ");
  const { sendMail } = await import("./gmail");
  const { piPdf } = await import("./docPdf");
  const kit = await import("./quoteMail");
  try {
    const pdf = await piPdf(id);
    // the document name typed on the form (without .pdf), made safe for a file name
    const dn = (str(f, "docname") ?? "").replace(/\.pdf$/i, "").replace(/[\/\\:*?"<>|]+/g, "-").replace(/\s+/g, " ").trim().slice(0, 150);
    const docFile = dn ? `${dn}.pdf` : null;
    const tv = str(f, "trail"); const trail = tv && tv !== "none" ? await (await import("./mailTrail")).trailFor(p.enquiry_id, tv === "1" ? "default" : tv) : null;
    const res = await sendMail({
      ...(trail ? { threadId: trail.threadId, inReplyTo: trail.messageId } : {}),
      to, cc: ccU.length ? ccU.join(", ") : undefined, subject: str(f, "subject") ?? `Pro-Forma Invoice ${p.pi_no ?? ""}`,
      text: `${str(f, "body") ?? ""}\n\n${kit.SIGNATURE_TEXT}`, html: kit.mailHtml(str(f, "body") ?? ""), inline: kit.logoInline(),
      attachments: pdf ? [{ filename: docFile ?? pdf.filename, mime: "application/pdf", content: pdf.buffer }] : [],
    });
    const testOnly = [...toU, ...ccU].every((e) => /@ashokarolls\.com$/i.test(e)); // a mail only to our own addresses is a test: it goes, but the PI is not marked as sent
    if (!testOnly) {
      await run("UPDATE proforma_invoices SET sent_at=COALESCE(sent_at, now()), sent_on=COALESCE(sent_on, current_date), emailed_at=now(), sent_via='email', sent_to=$2, email_link=$3 WHERE id=$1",
        [id, to, `https://mail.google.com/mail/?authuser=marketing@ashokarolls.com#all/${res.id}`]);
      await run("UPDATE enquiries SET stage=CASE WHEN stage IN ('enquiry','quoted','revised','po') THEN 'pi' ELSE stage END WHERE id=$1", [p.enquiry_id]);
      await log(p.enquiry_id, "PI emailed from marketing@", `${p.pi_no ?? ""} → ${to}${ccU.length ? " (cc " + ccU.join(", ") + ")" : ""}`);
    }
  } catch (e) {
    bad((e as Error).message);
  }
  redirect(back);
}
