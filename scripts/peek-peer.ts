import { getDb } from "../src/lib/db";
(async () => {
  const db = await getDb();
  const m = (await db.query<{ k: string; subject: string; body_text: string; classification: string }>(`SELECT gmail_msg_id k, subject, body_text, classification FROM emails WHERE from_addr ILIKE '%peerpaper%' ORDER BY sent_at DESC LIMIT 1`)).rows[0];
  console.log("SUBJECT:", m.subject, "| class:", m.classification);
  console.log("BODY:", (m.body_text ?? "").replace(/\s+/g, " ").slice(0, 1200));
  const a = (await db.query<{ filename: string; size: number; t: string }>(`SELECT filename, size, left(replace(text_content, E'\n', ' '), 330) t FROM email_attachments WHERE email_key=$1 ORDER BY filename`, [m.k])).rows;
  console.log("ATTACHMENTS:", a.length);
  for (const x of a.slice(0, 15)) console.log("-", x.filename, `(${Math.round(x.size / 1024)}kB)`, "::", (x.t ?? "").replace(/\s+/g, " ").slice(0, 330));
  process.exit(0);
})();
