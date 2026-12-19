/** Where a mail opens in Gmail. Only mail that is really in the marketing Gmail can; anything else only has the app's own copy (null).
 *  A mail Gmail synced itself has a 16-digit hex id and a real thread id. A mail imported from an export ("mid:<Message-ID>") may or may not be in that Gmail:
 *  Gmail is asked for it by its Message-ID, and only a mail Gmail really has gets a Gmail link (with Gmail's own thread id). */
export const GMAIL = "https://mail.google.com/mail/?authuser=marketing@ashokarolls.com";

export async function resolveGmailUrl(m: { gmail_msg_id: string; thread_hex?: string | null; mailbox?: string | null; message_id?: string | null }): Promise<string | null> {
  if (m.mailbox && m.mailbox !== "marketing") return null;
  if (/^[0-9a-f]{16}$/.test(m.gmail_msg_id)) return `${GMAIL}#all/${m.thread_hex || m.gmail_msg_id}`;
  const id = (m.message_id || (m.gmail_msg_id.startsWith("mid:") ? m.gmail_msg_id.slice(4) : "")).replace(/^<|>$/g, "").trim();
  if (!id) return null;
  try {
    const { modifyToken } = await import("./gmail");
    const token = await modifyToken();
    const r = await fetch(`https://gmail.googleapis.com/gmail/v1/users/me/messages?maxResults=1&q=${encodeURIComponent("rfc822msgid:" + id)}`, { headers: { authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(8000) });
    const j = (await r.json()) as { messages?: { id: string; threadId: string }[] };
    const t = j.messages?.[0]?.threadId;
    return t ? `${GMAIL}#all/${t}` : null;
  } catch { return null; }
}
