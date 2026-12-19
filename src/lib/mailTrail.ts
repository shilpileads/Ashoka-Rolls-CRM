import { one, query } from "./db";

export interface Trail { subject: string; messageId: string; threadId: string; sentAt: string | null; kind: "quote" | "client"; about?: string; href?: string }

const hexThread = (t: string) => { let x = t.replace(/^t:/, ""); if (/^\d+$/.test(x)) { try { x = BigInt(x).toString(16); } catch { /* keep */ } } return x; };
const rawId = (m: { message_id: string | null; gmail_msg_id: string }) => (m.message_id ?? m.gmail_msg_id.replace(/^mid:/, "")).replace(/^<|>$/g, "");

/**
 * The mail trail a quotation goes out on, so the client sees one conversation:
 *  1. the last quotation mail we already sent from marketing@ on this enquiry (a revision stays on that trail);
 *  2. otherwise the client's own enquiry mail: the quotation is a reply on it, whoever the To / Cc are changed to (a forwarder's mail can be answered to the real client).
 * The thread is kept in our mailbox by its Gmail thread id and the In-Reply-To header, so the people addressed do not have to be the people who wrote.
 */
export async function lastQuoteTrail(enquiryId: number): Promise<Trail | null> {
  const m = await one<{ message_id: string | null; gmail_msg_id: string; thread_id: string | null; subject: string | null; sent_at: string | null }>(
    `SELECT message_id, gmail_msg_id, thread_id, subject, sent_at::text AS sent_at FROM emails
     WHERE enquiry_id=$1 AND direction='out' AND mailbox='marketing' AND classification IN ('quotation','revised_quotation') AND thread_id IS NOT NULL
     ORDER BY sent_at DESC LIMIT 1`, [enquiryId]);
  if (m && m.thread_id) return { subject: "Re: " + (m.subject ?? "Quotation").replace(/^\s*((re|fwd?)\s*:\s*)+/i, ""), messageId: `<${rawId(m)}>`, threadId: hexThread(m.thread_id), sentAt: m.sent_at, kind: "quote" };
  // the client's own mail: the first mail that asked, and the newest mail on its thread to answer
  const first = await one<{ thread_id: string | null; subject: string | null; from_addr: string | null; from_name: string | null }>(
    `SELECT thread_id, subject, from_addr, from_name FROM emails WHERE enquiry_id=$1 AND direction='in' AND thread_id IS NOT NULL
     ORDER BY (classification='enquiry') DESC, sent_at ASC LIMIT 1`, [enquiryId]);
  if (!first || !first.thread_id) return null;
  const last = await one<{ message_id: string | null; gmail_msg_id: string; sent_at: string | null }>(
    "SELECT message_id, gmail_msg_id, sent_at::text AS sent_at FROM emails WHERE thread_id=$1 ORDER BY sent_at DESC LIMIT 1", [first.thread_id]);
  if (!last) return null;
  return { subject: "Re: " + (first.subject ?? "Enquiry").replace(/^\s*((re|fwd?)\s*:\s*)+/i, ""), messageId: `<${rawId(last)}>`, threadId: hexThread(first.thread_id), sentAt: last.sent_at, kind: "client", about: first.from_name || first.from_addr || undefined };
}

export interface TrailOption extends Trail { key: string; who?: string }

/** The client's NEWEST mail on this enquiry, answered on its own thread. */
async function newestClientTrail(enquiryId: number): Promise<Trail | null> {
  const m = await one<{ thread_id: string | null; subject: string | null; from_addr: string | null; from_name: string | null }>(
    "SELECT thread_id, subject, from_addr, from_name FROM emails WHERE enquiry_id=$1 AND direction='in' AND thread_id IS NOT NULL AND classification IN ('enquiry','followup','other','quotation','revised_quotation') ORDER BY sent_at DESC LIMIT 1", [enquiryId]);
  if (!m || !m.thread_id) return null;
  const last = await one<{ message_id: string | null; gmail_msg_id: string; sent_at: string | null }>("SELECT message_id, gmail_msg_id, sent_at::text AS sent_at FROM emails WHERE thread_id=$1 ORDER BY sent_at DESC LIMIT 1", [m.thread_id]);
  if (!last) return null;
  return { subject: "Re: " + (m.subject ?? "Enquiry").replace(/^\s*((re|fwd?)\s*:\s*)+/i, ""), messageId: `<${rawId(last)}>`, threadId: hexThread(m.thread_id), sentAt: last.sent_at, kind: "client", about: m.from_name || m.from_addr || undefined };
}
/** The earlier quotation thread: the last quotation mail we sent on this enquiry. */
async function quoteThreadTrail(enquiryId: number): Promise<Trail | null> {
  const m = await one<{ message_id: string | null; gmail_msg_id: string; thread_id: string | null; subject: string | null; sent_at: string | null }>(
    `SELECT message_id, gmail_msg_id, thread_id, subject, sent_at::text AS sent_at FROM emails WHERE enquiry_id=$1 AND direction='out' AND mailbox='marketing' AND classification IN ('quotation','revised_quotation') AND thread_id IS NOT NULL ORDER BY sent_at DESC LIMIT 1`, [enquiryId]);
  if (!m || !m.thread_id) return null;
  return { subject: "Re: " + (m.subject ?? "Quotation").replace(/^\s*((re|fwd?)\s*:\s*)+/i, ""), messageId: `<${rawId(m)}>`, threadId: hexThread(m.thread_id), sentAt: m.sent_at, kind: "quote" };
}

/** Everything the quotation could be sent on, and which one is the default: the client's newest mail when it is newer than our last quotation mail, otherwise the quotation thread. */
export async function trailOptions(enquiryId: number): Promise<{ options: TrailOption[]; others: TrailOption[]; defaultKey: string }> {
  const client = await newestClientTrail(enquiryId), quote = await quoteThreadTrail(enquiryId);
  const options: TrailOption[] = [];
  if (client) options.push({ ...client, key: "client" });
  if (quote) options.push({ ...quote, key: "quote" });
  const defaultKey = client && (!quote || (client.sentAt ?? "") > (quote.sentAt ?? "")) ? "client" : quote ? "quote" : "none";
  // other recent mails from the same company (any enquiry), newest first, for the rare case a different conversation is wanted
  const used = new Set(options.map((o) => o.threadId));
  const rows = await query<{ thread_id: string; subject: string | null; from_name: string | null; from_addr: string | null; sent_at: string; message_id: string | null; gmail_msg_id: string }>(
    `SELECT DISTINCT ON (m.thread_id) m.thread_id, m.subject, m.from_name, m.from_addr, m.sent_at::text AS sent_at, m.message_id, m.gmail_msg_id
     FROM emails m WHERE m.client_id=(SELECT client_id FROM enquiries WHERE id=$1) AND m.mailbox='marketing' AND m.direction='in' AND m.thread_id IS NOT NULL
       AND m.classification NOT IN ('payment_reminder','report','vendor') ORDER BY m.thread_id, m.sent_at DESC`, [enquiryId]);
  const others: TrailOption[] = rows.filter((r) => !used.has(hexThread(r.thread_id))).sort((a, b) => b.sent_at.localeCompare(a.sent_at)).slice(0, 8)
    .map((r) => ({ key: "thread:" + hexThread(r.thread_id), subject: "Re: " + (r.subject ?? "Mail").replace(/^\s*((re|fwd?)\s*:\s*)+/i, ""), messageId: `<${rawId(r)}>`, threadId: hexThread(r.thread_id), sentAt: r.sent_at, kind: "client" as const, about: r.from_name || r.from_addr || undefined }));
  return { options, others, defaultKey };
}

/** The trail the form chose: "client", "quote", or "default" (the old behaviour). */
export async function trailFor(enquiryId: number, which: string): Promise<Trail | null> {
  if (which.startsWith("thread:")) {
    const hex = which.slice(7);
    const m = await one<{ message_id: string | null; gmail_msg_id: string; subject: string | null; sent_at: string | null; from_name: string | null; from_addr: string | null }>(
      "SELECT message_id, gmail_msg_id, subject, sent_at::text AS sent_at, from_name, from_addr FROM emails WHERE thread_hex=$1 ORDER BY sent_at DESC LIMIT 1", [hex]);
    if (!m) return null;
    return { subject: "Re: " + (m.subject ?? "Mail").replace(/^\s*((re|fwd?)\s*:\s*)+/i, ""), messageId: `<${rawId(m)}>`, threadId: hex, sentAt: m.sent_at, kind: "client", about: m.from_name || m.from_addr || undefined };
  }
  if (which === "pi") return piThreadTrail(enquiryId);
  if (which === "po") return (await orderThreadTrail(enquiryId)).trail;
  if (which === "client") return newestClientTrail(enquiryId);
  if (which === "quote") return quoteThreadTrail(enquiryId);
  return lastQuoteTrail(enquiryId);
}

// ---- the mail a proforma invoice goes out on -------------------------------------------------------------------------------------------------------------------
// In this order, and only a mail that really belongs to THIS order:
//  (1) the mail the earlier PI of this order already went on (a revised PI is a reply on the back of it);
//  (2) the client's order mail (job work order / purchase order) or the mail that carries the challan: one linked to this enquiry, or one of the company that
//      names this order's challan number, PO number or roller size;
//  (3) the quotation mail of this order;
//  otherwise a new mail, and the form says why.

const gmailThread = (threadId: string) => `https://mail.google.com/mail/?authuser=marketing@ashokarolls.com#all/${threadId}`;
const dmyShort = (iso: string | null) => (iso ? new Date(iso).toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric" }) : "");

/** The mail our earlier PI of this enquiry went on: a PI mail we sent on this enquiry, or any mail we sent to this company with the PI number in its subject. */
async function piThreadTrail(enquiryId: number): Promise<Trail | null> {
  const nos = (await query<{ pi_no: string | null }>("SELECT DISTINCT pi_no FROM proforma_invoices WHERE enquiry_id=$1 AND pi_no IS NOT NULL", [enquiryId])).map((r) => r.pi_no!.trim()).filter(Boolean);
  const pats = [...new Set(nos.flatMap((n) => [n, n.split("/").pop() ?? ""]).filter((x) => x.length >= 5 && /\d/.test(x)))].map((x) => `%${x}%`);
  const m = await one<{ message_id: string | null; gmail_msg_id: string; thread_id: string | null; subject: string | null; sent_at: string | null }>(
    `SELECT message_id, gmail_msg_id, thread_id, subject, sent_at::text AS sent_at FROM emails
     WHERE direction='out' AND mailbox='marketing' AND thread_id IS NOT NULL
       AND ((enquiry_id=$1 AND classification='pi') OR (client_id=(SELECT client_id FROM enquiries WHERE id=$1) AND subject ILIKE ANY($2::text[])))
     ORDER BY sent_at DESC LIMIT 1`, [enquiryId, pats.length ? pats : ["%__no_pi_number__%"]]);
  if (!m || !m.thread_id) return null;
  return { subject: "Re: " + (m.subject ?? "Pro-Forma Invoice").replace(/^\s*((re|fwd?)\s*:\s*)+/i, ""), messageId: `<${rawId(m)}>`, threadId: hexThread(m.thread_id), sentAt: m.sent_at, kind: "quote" };
}

/** What identifies this order in the client's own mails: its challan number(s), PO number(s), and the roller size (dia and face length). */
async function orderMarks(enquiryId: number) {
  const pis = await query<{ doc_json: string | null; details_json: string | null; po_ref: string | null; id: number }>("SELECT id, doc_json, details_json::text AS details_json, po_ref FROM proforma_invoices WHERE enquiry_id=$1", [enquiryId]);
  const docs = await query<{ name: string | null }>("SELECT name FROM documents WHERE enquiry_id=$1 AND kind IN ('challan','po')", [enquiryId]);
  const pos = await query<{ po_no: string | null }>("SELECT po_no FROM purchase_orders WHERE enquiry_id=$1", [enquiryId]);
  const descs = await query<{ description: string }>("SELECT l.description FROM pi_lines l JOIN proforma_invoices p ON p.id=l.pi_id WHERE p.enquiry_id=$1", [enquiryId]);
  const blob = [...pis.flatMap((p) => [p.doc_json, p.details_json]), ...docs.map((d) => d.name)].join(" \n ");
  const ids = new Set<string>();
  for (const m of blob.matchAll(/\b[A-Z]{0,4}\d{7,}\b/g)) ids.add(m[0]);                       // challan numbers like R2181126064
  for (const x of [...pos.map((p) => p.po_no), ...pis.map((p) => p.po_ref)]) if (x && x.trim().length >= 4) ids.add(x.trim());
  let size: [string, string] | null = null;
  for (const d of descs) { const m = /Dia\s*(\d+)(?:\.\d+)?\s*(?:mm)?\s*[xX×]\s*(\d+)/i.exec(d.description); if (m) { size = [m[1], m[2]]; break; } }
  return { ids: [...ids], size };
}

/** The client's order mail (job work order / purchase order) or the mail that carries the challan, for THIS order. */
async function orderThreadTrail(enquiryId: number): Promise<{ trail: Trail | null; skipped: string | null }> {
  const { ids, size } = await orderMarks(enquiryId);
  const pats = ids.length ? ids.map((x) => `%${x}%`) : ["%__no_order_mark__%"];
  const [sa, sb] = size ? [`%${size[0]}%`, `%${size[1]}%`] : ["%__no_size__%", "%__no_size__%"];
  type R = { thread_id: string; subject: string | null; from_addr: string | null; from_name: string | null; classification: string | null };
  const m = await one<R>(
    `SELECT thread_id, subject, from_addr, from_name, classification FROM emails
     WHERE direction='in' AND mailbox='marketing' AND thread_id IS NOT NULL AND client_id=(SELECT client_id FROM enquiries WHERE id=$1)
       AND ((enquiry_id=$1 AND classification IN ('po','other','followup'))
         OR (classification IN ('po','other','followup','payment') AND ((COALESCE(subject,'') || ' ' || COALESCE(body_text,'')) ILIKE ANY($2::text[])
              OR ((COALESCE(subject,'') || ' ' || COALESCE(body_text,'')) ILIKE $3 AND (COALESCE(subject,'') || ' ' || COALESCE(body_text,'')) ILIKE $4))))
     ORDER BY (enquiry_id=$1) DESC, sent_at DESC LIMIT 1`, [enquiryId, pats, sa, sb]);
  if (!m) {
    const other = await one<{ subject: string | null; sent_at: string | null }>("SELECT subject, sent_at::text AS sent_at FROM emails WHERE direction='in' AND classification='po' AND mailbox='marketing' AND client_id=(SELECT client_id FROM enquiries WHERE id=$1) ORDER BY sent_at DESC LIMIT 1", [enquiryId]);
    return { trail: null, skipped: other ? `The company's latest order mail ("${(other.subject ?? "").slice(0, 70)}", ${dmyShort(other.sent_at)}) does not mention this order's challan, PO number or roller size, so it is not used.` : null };
  }
  const last = await one<{ message_id: string | null; gmail_msg_id: string; sent_at: string | null }>("SELECT message_id, gmail_msg_id, sent_at::text AS sent_at FROM emails WHERE thread_id=$1 ORDER BY sent_at DESC LIMIT 1", [m.thread_id]);
  if (!last) return { trail: null, skipped: null };
  return { trail: { subject: "Re: " + (m.subject ?? "Purchase order").replace(/^\s*((re|fwd?)\s*:\s*)+/i, ""), messageId: `<${rawId(last)}>`, threadId: hexThread(m.thread_id), sentAt: last.sent_at, kind: "client", about: m.from_name || m.from_addr || undefined }, skipped: null };
}

/** What a PI could be sent on, which is the default, and a plain sentence saying what was found (and what was not). */
export async function piTrailOptions(enquiryId: number): Promise<{ options: TrailOption[]; others: TrailOption[]; defaultKey: string; note: string }> {
  const base = await trailOptions(enquiryId);
  const [pi, ord] = await Promise.all([piThreadTrail(enquiryId), orderThreadTrail(enquiryId)]);
  const quote = base.options.find((o) => o.key === "quote") ?? null;
  const options: TrailOption[] = [];
  const seen = new Set<string>();
  const add = (key: string, t: Trail | null) => { if (t && !seen.has(t.threadId)) { seen.add(t.threadId); options.push({ ...t, key, href: gmailThread(t.threadId) }); } };
  add("pi", pi); add("po", ord.trail); add("quote", quote);
  for (const o of base.options) add(o.key, o);                 // the client's newest mail stays selectable
  const defaultKey = pi ? "pi" : ord.trail ? "po" : quote ? "quote" : "none";
  const note = pi ? "The earlier PI of this order went out on this mail, so this one is sent on the back of it."
    : ord.trail ? "No earlier PI mail was found. This is the client's order mail for this order (it names this order's challan, PO number or roller size), so the PI goes on it."
    : quote ? "No earlier PI mail and no order or challan mail for this order were found, so the PI goes on the quotation mail below."
    : "No earlier PI mail, no order or challan mail and no quotation mail were found for this order, so this goes as a new mail. You can still pick another mail of the company below.";
  return { options, others: base.others.filter((o) => !seen.has(o.threadId)), defaultKey, note: [note, ord.skipped && !ord.trail ? ord.skipped : ""].filter(Boolean).join(" ") };
}
