import fs from "node:fs";
import { getDb } from "../src/lib/db";
(async () => {
  const db = await getDb();
  const r = (await db.query<{ key: string; has: boolean; sent: string }>(`SELECT gmail_msg_id key, has_attachments has, sent_at::text sent FROM emails WHERE subject ILIKE '%INQ#10918803%' ORDER BY sent_at`)).rows;
  console.log(r.map((x) => `${x.sent.slice(0, 16)} has_attachments=${x.has}`).join("\n"));
  const a = (await db.query<{ email_key: string; filename: string; mime: string; size: number; saved_path: string | null; kind: string }>(
    `SELECT a.email_key, a.filename, a.mime, a.size, a.saved_path, a.kind FROM email_attachments a JOIN emails m ON m.gmail_msg_id=a.email_key WHERE m.subject ILIKE '%INQ#10918803%' ORDER BY a.id`)).rows;
  console.table(a.map((x) => ({ file: x.filename, mime: x.mime, kb: Math.round((x.size ?? 0) / 1024), kind: x.kind, exists: x.saved_path ? fs.existsSync(x.saved_path) : "no path", path: (x.saved_path ?? "").slice(-50) })));
  console.table((await db.query(`SELECT d.id, d.kind, d.name, d.enquiry_id FROM documents d JOIN emails m ON m.gmail_msg_id=d.gmail_msg_id WHERE m.subject ILIKE '%INQ#10918803%'`)).rows);
  process.exit(0);
})();
