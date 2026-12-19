"use server";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { cookies } from "next/headers";
import { one, query, run } from "./db";
import { applyAssignedDate } from "./assignDate";
import { isOwn } from "./ingest/classify";
import { refLabel } from "./clientRef";
import { insertRollsFromForm, readRollsInto } from "./rollRead";
import { cleanName, parseSignature } from "./ingest/contacts";
import { mailState, syncMail } from "./mailSync";
import { judgeWaiting } from "./mailJudge";
import { addAddress } from "./addresses";
import { refTokens } from "./enquiryRefs";

const s = (f: FormData, k: string) => { const v = f.get(k); return typeof v === "string" && v.trim() !== "" ? v.trim() : null; };
const n = (f: FormData, k: string) => { const v = s(f, k); const x = v === null ? NaN : parseInt(v, 10); return Number.isFinite(x) ? x : null; };
const fyOf = (d: Date) => { const y = d.getFullYear(); const st = d.getMonth() >= 3 ? y : y - 1; return { label: `${String(st % 100).padStart(2, "0")}-${String((st + 1) % 100).padStart(2, "0")}`, long: `${st}-${String((st + 1) % 100).padStart(2, "0")}` }; };

/** "Check mail now" button. */
export async function checkMailNow() {
  // runs in the background: the button answers at once and the page shows the progress
  void syncMail();
  revalidatePath("/", "layout");
  redirect("/mail?note=" + encodeURIComponent("Checking marketing@ now. This page updates by itself."));
}

/** Re-reads Gmail from a chosen date and stores anything not already here; reports what Gmail has against what is stored. */
export async function recheckMail(f: FormData) {
  const d = s(f, "since") ?? "2026-10-01";
  const t = Math.floor(new Date(d + "T00:00:00Z").getTime() / 1000);
  const st = mailState();
  void syncMail({ since: t }).then((r) => {
    st.lastRecheck = r.error ? `Re-check since ${d} failed: ${r.error}` : `Re-check since ${d}: Gmail has ${r.gmail} mails, ${r.inDb} are stored here (${r.stored} were missing and have now been added).`;
  });
  revalidatePath("/", "layout");
  redirect("/mail?note=" + encodeURIComponent(`Re-reading Gmail since ${d}. The result appears here in a minute.`));
}

/** One click: turn a waiting mail into a real enquiry (company, contact, thread and attachments all linked). */
export async function createFromMailCore(f: FormData): Promise<number> {
  const mid = s(f, "email");
  if (!mid) throw new Error("no mail given");
  const m = await one<{ from_addr: string | null; from_name: string | null; subject: string | null; sent_at: string; thread_id: string | null; client_id: number | null; body_text: string | null;
                         to_addr: string | null; cc_addr: string | null; names: Record<string, string> | null }>(
    "SELECT from_addr, from_name, subject, sent_at::text AS sent_at, thread_id, client_id, body_text, to_addr, cc_addr, names FROM emails WHERE gmail_msg_id=$1", [mid]);
  if (!m) throw new Error("mail not found");

  let clientId = n(f, "client_id") ?? m!.client_id;
  const newName = s(f, "new_client_name");
  // the company box is filled with the matched company but can be edited: a corrected spelling renames the lead, a different name is a different company
  const change = s(f, "company_change");
  if (clientId && newName && change === "new") clientId = null;
  else if (clientId && newName && change === "rename") await run("UPDATE clients SET name=$2 WHERE id=$1 AND NOT in_tally AND NOT EXISTS (SELECT 1 FROM clients o WHERE lower(o.name)=lower($2) AND o.id<>$1)", [clientId, newName]);
  if (!clientId) {
    if (!newName) throw new Error("Type the company name for this enquiry.");
    const ex = await one<{ id: number }>("SELECT id FROM clients WHERE lower(name)=lower($1)", [newName]);
    clientId = ex?.id ?? (await one<{ id: number }>(
      "INSERT INTO clients (name, customer_type, market_type, name_ok, industry, industry_src) VALUES ($1,'New Prospect','Domestic',true,$2,$3) RETURNING id", [newName, s(f, "industry"), s(f, "industry") ? "ai" : null]))!.id;
  }
  // everyone on the mail becomes a contact of the company: the sender (with name, designation and phone read from the signature)
  // and anyone copied. They are all linked to this enquiry, and stay on the company for future quotations.
  const people: { email: string; role: "sender" | "cc" }[] = [];
  if (m!.from_addr && !isOwn(m!.from_addr)) people.push({ email: m!.from_addr.toLowerCase(), role: "sender" });
  for (const a of `${m!.to_addr ?? ""},${m!.cc_addr ?? ""}`.split(",").map((x) => x.trim().toLowerCase()).filter((x) => x.includes("@")))
    if (!isOwn(a) && !/(noreply|no-reply|mailer-daemon)/.test(a) && !people.some((p) => p.email === a)) people.push({ email: a, role: "cc" });
  const sig = parseSignature(m!.body_text ?? "", m!.from_name, m!.from_addr ?? "");
  const pids: { id: number; role: string }[] = [];
  for (const p of people) {
    const isSender = p.role === "sender";
    const name = isSender ? sig.name ?? cleanName(m!.from_name, p.email) : cleanName(m!.names?.[p.email] ?? null, p.email);
    const phone = isSender && sig.phones.length ? sig.phones.join("; ") : null;
    const ex = await one<{ id: number }>("SELECT id FROM contacts WHERE client_id=$1 AND lower(email)=$2 LIMIT 1", [clientId, p.email]);
    let id = ex?.id;
    if (id) {
      // only fill what is empty: never overwrite what someone has already corrected
      await run(`UPDATE contacts SET name=COALESCE(NULLIF(name,''),$2), designation=COALESCE(NULLIF(designation,''),$3), phone=COALESCE(NULLIF(phone,''),$4) WHERE id=$1`,
        [id, name, isSender ? sig.designation : null, phone]);
    } else {
      id = (await one<{ id: number }>("INSERT INTO contacts (client_id, name, designation, email, phone, is_primary) VALUES ($1,$2,$3,$4,$5,false) RETURNING id",
        [clientId, name, isSender ? sig.designation : null, p.email, phone]))!.id;
    }
    pids.push({ id, role: p.role });
  }
  const contactId = pids.find((p) => p.role === "sender")?.id ?? pids[0]?.id ?? null;

  // no manager picked: the sales manager is the one who wrote the mail (when it is one of ours), else one of our people it was addressed to (never someone only copied);
  // only then does the company keep the manager it already has
  let mailManager: number | null = null;
  if (n(f, "sales_manager_id") === null) {
    const team = await query<{ id: number; name: string; email: string | null }>("SELECT id, name, email FROM app_users WHERE active AND role='sales'");
    const who = (addr: string): number | null => {
      const a = addr.trim().toLowerCase(); if (!a.includes("@")) return null;
      const byMail = team.find((u) => (u.email ?? "").toLowerCase() === a); if (byMail) return byMail.id;
      if (!isOwn(a)) return null;
      const parts = a.split("@")[0].split(/[._\-]+/).filter((x) => x.length >= 3);
      return team.find((u) => { const nt = u.name.toLowerCase().split(/[^a-z]+/).filter((x) => x.length >= 3); return parts.some((t) => nt.includes(t)); })?.id ?? null;
    };
    mailManager = (m!.from_addr ? who(m!.from_addr) : null) ?? (`${m!.to_addr ?? ""}`.split(",").map((x) => who(x)).find((x) => x != null) ?? null);
  }
  const companyManager = n(f, "sales_manager_id") === null
    ? mailManager ?? (await one<{ m: number | null }>("SELECT sales_manager_id AS m FROM enquiries WHERE client_id=$1 AND sales_manager_id IS NOT NULL AND duplicate_of IS NULL ORDER BY enquiry_date DESC, id DESC LIMIT 1", [clientId]))?.m ?? null
    : null;
  const type = (s(f, "work") ?? s(f, "enquiry_type")) === "new_roll" ? "new_roll" : "jobwork";
  const kindRaw = s(f, "work_kind_new") ?? s(f, "work_kind");
  const kind = kindRaw && kindRaw !== "__add__" ? kindRaw : null;
  const dateIn = s(f, "enquiry_date");
  const when = dateIn && /^\d{4}-\d{2}-\d{2}$/.test(dateIn) ? new Date(dateIn + "T09:00:00") : new Date(m!.sent_at);
  const fy = fyOf(when);
  const prefix = `${type === "new_roll" ? "NR" : "JW"}-${fy.label}/`;
  const cnt = await one<{ n: number }>("SELECT COALESCE(max(substring(ref from '[0-9]+$')::int), 0)::int AS n FROM enquiries WHERE ref LIKE $1", [prefix + "%"]);
  const ref = `${prefix}${String((cnt?.n ?? 0) + 1).padStart(4, "0")}`;
  const cnt2 = await one<{ n: number }>("SELECT COALESCE(max(substring(enquiry_no from '[0-9]+$')::int), 0)::int AS n FROM enquiries WHERE enquiry_no LIKE $1", [`AR/ENQ/${fy.long}/%`]);
  const enquiryNo = `AR/ENQ/${fy.long}/${String((cnt2?.n ?? 0) + 1).padStart(4, "0")}`;

  // never a second enquiry for the same RFQ: if an enquiry of this company already carries the reference number in this mail's subject, the mail is filed on THAT enquiry
  let existingId: number | null = null;
  {
    const toks = refTokens(m!.subject ?? "");
    if (toks.length) {
      const hit = await query<{ id: number }>(
        `SELECT e.id FROM enquiries e WHERE e.client_id=$1 AND e.duplicate_of IS NULL AND e.enquiry_date >= current_date - 240
           AND (${toks.map((_, i) => `(e.subject ILIKE '%' || $${i + 2} || '%' OR e.client_ref ILIKE '%' || $${i + 2} || '%')`).join(" OR ")})
         ORDER BY (SELECT count(*) FROM emails x WHERE x.enquiry_id=e.id) DESC, e.id LIMIT 1`, [clientId, ...toks]);
      existingId = hit[0]?.id ?? null;
    }
  }
  const e = existingId ?? (await one<{ id: number }>(
    `INSERT INTO enquiries (enquiry_no, ref, client_id, contact_id, enquiry_date, received_at, source, enquiry_type, subject, sales_manager_id, stage, status, client_ref)
     VALUES ($1,$2,$3,$4,$5::date,$6,$11,$7,$8,$9,'enquiry','open',$10) RETURNING id`,
    [enquiryNo, ref, clientId, contactId, when.toISOString().slice(0, 10), when.toISOString(), type, (s(f, "subject") ?? m!.subject ?? "").slice(0, 300), n(f, "sales_manager_id") ?? companyManager,
     s(f, "client_ref") ?? refLabel(m!.subject), (() => { const x = s(f, "source"); return !x || x === "Email" ? "Email - marketing@" : x; })()]))!.id;

  await applyAssignedDate(e, f);
  for (const p of pids) await run("INSERT INTO enquiry_contacts (enquiry_id, contact_id, role) VALUES ($1,$2,$3) ON CONFLICT DO NOTHING", [e, p.id, p.role]);
  {
    const sel = s(f, "address_id");
    let addressId = sel && sel !== "new" && sel !== "0" ? parseInt(sel, 10) : null;
    const na = s(f, "new_address"), nc = s(f, "new_city"), ns = s(f, "new_state");
    if (na || nc) addressId = await addAddress(clientId, na, nc, ns);
    else if (sel === "0") addressId = (await one<{ id: number }>("SELECT id FROM client_addresses WHERE client_id=$1 ORDER BY id LIMIT 1", [clientId]))?.id ?? null;
    if (addressId) await run("UPDATE enquiries SET address_id=$2 WHERE id=$1", [e, addressId]);
  }

  // this mail, and the rest of its conversation, now belong to the enquiry
  await run("UPDATE emails SET enquiry_id=$2, client_id=$3, inbox_status='created', classification='enquiry', matched_by='created' WHERE gmail_msg_id=$1", [mid, e, clientId]);
  if (m!.thread_id) await run("UPDATE emails SET enquiry_id=$2, client_id=$3 WHERE thread_id=$1 AND enquiry_id IS NULL", [m!.thread_id, e, clientId]);
  // the roll lines in the mail become the enquiry's rolls, so it can be quoted straight away (an enquiry that already had its rolls keeps them: no second copy)
  const hasRolls = existingId ? ((await one<{ n: number }>("SELECT count(*)::int AS n FROM enquiry_rolls WHERE enquiry_id=$1", [e]))?.n ?? 0) > 0 : false;
  if (hasRolls) { /* already there */ }
  else if (f.get("roll_count") !== null) {
    await insertRollsFromForm(e, f, type, kind ?? "");
    if (type === "jobwork" && kind) await run("UPDATE enquiries SET jobwork_types=$2 WHERE id=$1", [e, kind]);
  } else {
    await readRollsInto(e, m!.subject, m!.body_text);
  }
  // the attachments of those mails become the enquiry's documents
  await run(
    `INSERT INTO documents (enquiry_id, client_id, kind, name, url, gmail_msg_id)
     SELECT $1, $2, a.kind, a.filename, 'file:///' || replace(a.saved_path, '\\', '/'), a.email_key
     FROM email_attachments a JOIN emails m ON m.gmail_msg_id=a.email_key
     WHERE m.enquiry_id=$1 AND a.saved_path IS NOT NULL AND (a.kind <> 'other' OR a.filename ~* '\\.(pdf|dwg|dxf|docx?|xlsx?)$' OR (a.filename ~* '\\.(jpe?g|png|tiff?)$' AND COALESCE(a.size,0) >= 40000 AND a.filename !~* '^(image\\d+|outlook|~)' AND a.filename !~* '(logo|signature|banner|footer|facebook|linkedin|twitter|instagram|youtube)'))
       AND NOT EXISTS (SELECT 1 FROM documents d WHERE d.gmail_msg_id=a.email_key AND d.name=a.filename)`, [e, clientId]);
  await run("UPDATE documents SET enquiry_id=$1, client_id=COALESCE(client_id,$2) WHERE enquiry_id IS NULL AND gmail_msg_id IN (SELECT gmail_msg_id FROM emails WHERE enquiry_id=$1)", [e, clientId]);
  await run("INSERT INTO activity (enquiry_id, action, detail) VALUES ($1,$3,$2)", [e, (m!.subject ?? "").slice(0, 120), existingId ? "Mail filed on this enquiry (same RFQ number), no second enquiry made" : "Enquiry created from marketing@ mail"]);
  return e;
}

/** The "create enquiry" button on a waiting mail. */
export async function createFromMail(f: FormData) {
  let id: number;
  try { id = await createFromMailCore(f); } catch (e) { redirect("/mail?err=" + encodeURIComponent(String((e as Error).message ?? e))); }
  void (await cookies());
  revalidatePath("/", "layout");
  redirect(`/enquiries/${id}`);
}

/** "Read rolls from the mail" on an enquiry that has none. */
export async function readRollsFromMail(f: FormData) {
  const id = n(f, "enquiry_id");
  if (!id) redirect("/enquiries");
  const m = await one<{ subject: string | null; body_text: string | null }>(
    `SELECT subject, body_text FROM emails WHERE enquiry_id=$1 AND direction='in' AND body_text IS NOT NULL AND classification IN ('enquiry','followup','other')
     ORDER BY sent_at ASC LIMIT 1`, [id]);
  const atts = await query<{ filename: string }>(
    `SELECT a.filename FROM email_attachments a JOIN emails x ON x.gmail_msg_id=a.email_key WHERE x.enquiry_id=$1 ORDER BY a.id`, [id]);
  const added = m ? await readRollsInto(id!, m.subject, m.body_text, atts) : 0;
  revalidatePath("/", "layout");
  redirect(`/enquiries/${id}` + (added ? "" : "?err=" + encodeURIComponent("Could not find roll sizes in the mail. Add the roll by hand.")));
}

/** A reply on an existing enquiry has been seen/handled. `lost=1` also marks the enquiry lost. */
export async function replyDone(f: FormData) {
  const mid = s(f, "email");
  if (mid) {
    if (s(f, "lost") === "1") {
      await run("UPDATE enquiries SET stage='lost', status='lost', lost_reason=COALESCE(lost_reason,'Client declined per email') WHERE id=(SELECT enquiry_id FROM emails WHERE gmail_msg_id=$1)", [mid]);
    }
    await run("UPDATE emails SET inbox_status='handled' WHERE gmail_msg_id=$1", [mid]);
  }
  revalidatePath("/", "layout");
  redirect("/mail");
}

/** The mail turned out not to be about a real enquiry: the enquiry is deleted (hidden, recoverable) and the mail cleared. */
export async function replyDelete(f: FormData) {
  const mid = s(f, "email");
  if (mid) {
    await run("UPDATE enquiries SET duplicate_of=id WHERE id=(SELECT enquiry_id FROM emails WHERE gmail_msg_id=$1) AND duplicate_of IS NULL", [mid]);
    await run("UPDATE emails SET inbox_status='dismissed' WHERE gmail_msg_id=$1", [mid]);
  }
  revalidatePath("/", "layout");
  redirect("/mail");
}

/** "Not an enquiry" for every ticked mail, or for everything shown. */
export async function dismissMany(f: FormData) {
  const ids = f.getAll("pick").map(String).filter(Boolean);
  const all = f.get("all") === "1" ? f.getAll("shown").map(String) : [];
  const list = all.length ? all : ids; // "Delete all" wins over any ticks
  if (list.length) await run("UPDATE emails SET inbox_status='dismissed' WHERE gmail_msg_id = ANY($1::text[]) AND inbox_status IN ('triage','new','history')", [list]);
  const back = s(f, "back");
  revalidatePath("/", "layout");
  redirect(back && back.startsWith("/") && !back.startsWith("//") ? back : "/mail#other");
}

export async function dismissMail(f: FormData) {
  const mid = s(f, "email");
  if (mid) await run("UPDATE emails SET inbox_status='dismissed', classification='other' WHERE gmail_msg_id=$1", [mid]);
  const back = s(f, "back");
  revalidatePath("/", "layout");
  redirect(back && back.startsWith("/") && !back.startsWith("//") ? back : "/mail");
}

/** "Re-read with AI": judges every waiting mail again and moves the wrong ones to the right box. */
export async function rejudgeAll() {
  const r = await judgeWaiting({ force: true });
  revalidatePath("/", "layout");
  redirect("/mail?note=" + encodeURIComponent(
    `Read ${r.judged} waiting mails${r.usedAi ? " with AI" : " with simple rules (AI key not available)"}: ${r.promoted} moved up to New enquiries, ${r.demoted} moved down to Other mail.`));
}

/** "Seen all": every waiting reply on this enquiry has been looked at. */
export async function replyDoneAll(f: FormData) {
  const id = parseInt(String(f.get("enquiry_id") ?? ""), 10);
  if (Number.isFinite(id)) await run("UPDATE emails SET inbox_status='handled' WHERE enquiry_id=$1 AND inbox_status='reply'", [id]);
  revalidatePath("/", "layout");
  redirect("/mail");
}
