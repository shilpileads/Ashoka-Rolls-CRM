import { query } from "@/lib/db";

/** The Gmail panel sends the mail that is open. This finds that mail in the app (by its sender, newest first) and hands the chat what the app already knows: the thread, the attachments with their text, the company and its recent enquiries. That saves the chat from searching for the mail itself (slow, and it fails when the stored subject is in another language). */
export async function openMailContext(text: string): Promise<string> {
  const m = text.match(/\[The mail open in Gmail right now\]\n([\s\S]*?)\n\n\[Question\]/);
  if (!m) return "";
  const from = m[1].match(/^From:(.*)$/m)?.[1] ?? "";
  const addrs = [...new Set([...from.matchAll(/<([^>\s]+@[^>\s]+)>/g)].map((x) => x[1].toLowerCase()))].filter((a) => !/@ashokarolls\.com$/i.test(a));
  if (!addrs.length) return "";
  const rows = await query<{ gmail_msg_id: string; thread_hex: string | null; subject: string | null; sent_at: string; client_id: number | null; enquiry_id: number | null }>(
    "SELECT gmail_msg_id, thread_hex, subject, sent_at::text AS sent_at, client_id, enquiry_id FROM emails WHERE lower(from_addr) LIKE ANY($1::text[]) AND sent_at > now() - interval '120 days' ORDER BY sent_at DESC LIMIT 6",
    [addrs.map((a) => `%${a}%`)]);
  if (!rows.length) return "\n\nTHE OPEN MAIL: the app has no mail from this sender in the last 120 days (it may not have been read by the app yet).";
  const top = rows[0];
  const ids = top.thread_hex ? (await query<{ id: string }>("SELECT gmail_msg_id AS id FROM emails WHERE thread_hex=$1", [top.thread_hex])).map((x) => x.id) : [top.gmail_msg_id];
  const atts = await query<{ filename: string | null; kind: string | null; size: number | null; t: string | null }>(
    "SELECT filename, kind, size, left(COALESCE(text_content,''), 600) AS t FROM email_attachments WHERE email_key = ANY($1::text[]) ORDER BY id LIMIT 12", [ids]);
  const cl = top.client_id ? (await query<{ id: number; name: string; in_tally: boolean }>("SELECT id, name, in_tally FROM clients WHERE id=$1", [top.client_id]))[0] : undefined;
  const enqs = top.client_id ? await query<{ id: number; d: string | null; subject: string | null; status: string | null }>("SELECT id, enquiry_date::text AS d, left(subject,80) AS subject, status FROM enquiries WHERE client_id=$1 AND duplicate_of IS NULL ORDER BY enquiry_date DESC NULLS LAST LIMIT 6", [top.client_id]) : [];
  return `\n\nTHE OPEN MAIL, ALREADY FOUND IN THE APP (use this; do not search for the mail again):
- stored subject: "${top.subject ?? ""}" · received ${top.sent_at.slice(0, 16)} · ${top.enquiry_id ? `already on an enquiry (id ${top.enquiry_id})` : "not linked to any enquiry yet"}
- company: ${cl ? `${cl.name} (${cl.in_tally ? "client" : "lead"}, /clients/${cl.id})` : "not identified"}
- attachments (${atts.length}): ${atts.length ? atts.map((a) => `${a.filename} [${a.kind ?? "?"}, ${Math.round((a.size ?? 0) / 1024)} KB] ${a.t ? "text starts: " + a.t.replace(/\s+/g, " ").slice(0, 300) : "(no text extracted: scanned; use read_attachment to read it with vision)"}`).join(" || ") : "none"}
- the company's latest enquiries: ${enqs.length ? enqs.map((e) => `${e.d ?? "?"} ${e.subject ?? ""} [${e.status ?? ""}]`).join(" | ") : "none"}`;
}
