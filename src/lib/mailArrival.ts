import { query, run } from "./db";
import { readToken } from "./gmail";

const OWN = /@(ashokarolls\.com|ashokaroll1|amdllp)/i;
let ready: Promise<void> | null = null;
const ensure = () => (ready ??= run("ALTER TABLE emails ADD COLUMN IF NOT EXISTS arrived_to text").catch((e) => { ready = null; throw e; }));

/**
 * Where a mail really first landed. Mail that Google copies to marketing@ keeps no trace in its To line (a customer who writes to many suppliers hides them all),
 * but Gmail records every hop: "X-Forwarded-For: sales@ marketing@" and a Delivered-To for each mailbox it passed through. The first one is where it arrived.
 */
export async function fillArrival(limit = 40): Promise<number> {
  await ensure();
  const rows = await query<{ gmail_msg_id: string; message_id: string | null; mailbox: string | null }>(
    `SELECT gmail_msg_id, message_id, mailbox FROM emails WHERE arrived_to IS NULL AND direction='in' AND mailbox='marketing' AND message_id IS NOT NULL AND inbox_status IN ('new','reply','triage')
     ORDER BY sent_at DESC LIMIT ${limit}`);
  if (!rows.length) return 0;
  const tok = await readToken("marketing");
  let n = 0;
  for (const r of rows) {
    let origin = "";
    try {
      const q = encodeURIComponent(`rfc822msgid:${r.message_id!.replace(/^<|>$/g, "")}`);
      const l = (await (await fetch(`https://gmail.googleapis.com/gmail/v1/users/me/messages?q=${q}`, { headers: { Authorization: `Bearer ${tok}` } })).json()) as { messages?: { id: string }[] };
      const id = l.messages?.[0]?.id;
      if (id) {
        const g = (await (await fetch(`https://gmail.googleapis.com/gmail/v1/users/me/messages/${id}?format=metadata&metadataHeaders=Delivered-To&metadataHeaders=X-Forwarded-For&metadataHeaders=X-Forwarded-To&metadataHeaders=To`, { headers: { Authorization: `Bearer ${tok}` } })).json()) as { payload?: { headers?: { name: string; value: string }[] } };
        const h = g.payload?.headers ?? [];
        const own = (v: string) => (v.match(/[\w.+'-]+@[\w.-]+/g) ?? []).filter((a) => OWN.test(a)).map((a) => a.split("@")[0].toLowerCase());
        const fwd = h.filter((x) => /^x-forwarded-for$/i.test(x.name)).flatMap((x) => own(x.value));
        const del = h.filter((x) => /^delivered-to$/i.test(x.name)).flatMap((x) => own(x.value));
        origin = fwd[0] ?? del[del.length - 1] ?? "";
      }
    } catch { /* leave empty: it is tried once and the To line is used */ }
    await run("UPDATE emails SET arrived_to=$2 WHERE gmail_msg_id=$1", [r.gmail_msg_id, origin]);
    if (origin) n++;
  }
  return n;
}
