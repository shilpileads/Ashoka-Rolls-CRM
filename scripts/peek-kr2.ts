import { getDb } from "../src/lib/db";
(async () => {
  const db = await getDb();
  const m = (await db.query<{ k: string; to_addr: string; subject: string; body_text: string; sent: string }>(`SELECT m.gmail_msg_id k, m.to_addr, m.subject, m.body_text, m.sent_at::text sent FROM emails m JOIN clients c ON c.id=m.client_id WHERE c.name ILIKE 'K R Pulp%' AND m.direction='out' AND m.sent_at > '2026-10-08' ORDER BY m.sent_at LIMIT 3`)).rows;
  for (const x of m) {
    console.log("---", x.sent, "to:", x.to_addr, "| subj:", x.subject);
    console.log((x.body_text ?? "").replace(/\s+/g, " ").slice(0, 500));
    console.table((await db.query(`SELECT filename, kind, size FROM email_attachments WHERE email_key=$1`, [x.k])).rows);
  }
  process.exit(0);
})();
