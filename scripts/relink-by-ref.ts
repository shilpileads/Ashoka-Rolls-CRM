// 1) gives every enquiry the client's own request number (RFQ / enquiry no.) found in its mails, when there is one
// 2) mails that were filed under the wrong enquiry of the same company are moved to the enquiry whose client number they carry.
//    Only moves when the mail's number matches exactly ONE other enquiry and does not match the one it is on.
import { getDb } from "../src/lib/db";
import { refKeys, refTokens } from "../src/lib/clientRef";
(async () => {
  const db = await getDb();
  await db.query("ALTER TABLE enquiries ADD COLUMN IF NOT EXISTS client_ref text");
  type M = { gmail_msg_id: string; enquiry_id: number; subject: string | null; direction: string | null; sent_at: string; client_id: number };
  const mails = (await db.query<M>(
    `SELECT m.gmail_msg_id, m.enquiry_id, m.subject, m.direction, m.sent_at::text sent_at, e.client_id
     FROM emails m JOIN enquiries e ON e.id=m.enquiry_id WHERE e.duplicate_of IS NULL ORDER BY m.sent_at`)).rows;
  // a client number belongs to the enquiry whose earliest mail carried it (a later mail that quotes it is a continuation of that one)
  const ownerOf = new Map<string, number>(); // `${client}|${key}` -> enquiry
  const tokenOf = new Map<string, string>(); // key -> token as written
  for (const m of mails) {
    const toks = refTokens(m.subject);
    for (const t of toks) {
      const k = t.replace(/^RFQ\s+/i, "").toLowerCase(), id = `${m.client_id}|${k}`;
      if (!ownerOf.has(id)) { ownerOf.set(id, m.enquiry_id); tokenOf.set(id, t); }
    }
  }
  const labels = new Map<number, string[]>();
  for (const [id, enq] of ownerOf) labels.set(enq, [...(labels.get(enq) ?? []), tokenOf.get(id)!]);
  for (const [enq, toks] of labels) await db.query("UPDATE enquiries SET client_ref=$2 WHERE id=$1", [enq, toks.slice(0, 3).join(" · ")]);
  console.log("enquiries given the client's own number:", labels.size);

  let moved = 0;
  for (const m of mails) {
    const k = refKeys(m.subject); if (!k.length) continue;
    const owners = new Set(k.map((x) => ownerOf.get(`${m.client_id}|${x}`)!));
    if (owners.size !== 1) continue;
    const to = [...owners][0];
    if (to === m.enquiry_id) continue;
    await db.query("UPDATE emails SET enquiry_id=$2 WHERE gmail_msg_id=$1", [m.gmail_msg_id, to]);
    await db.query("UPDATE documents SET enquiry_id=$2 WHERE gmail_msg_id=$1", [m.gmail_msg_id, to]);
    moved++;
    console.log(`moved ${m.sent_at.slice(0, 10)} ${m.direction} "${(m.subject ?? "").slice(0, 55)}" : enquiry ${m.enquiry_id} -> ${to}`);
  }
  console.log("mails moved to the enquiry carrying their number:", moved);
  process.exit(0);
})();
