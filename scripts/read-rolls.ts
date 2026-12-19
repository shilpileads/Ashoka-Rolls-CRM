// 48h quote-due setting + reads rolls from the mail for recent enquiries that have none.
import { getDb } from "../src/lib/db";
import { readRollsInto } from "../src/lib/rollRead";
(async () => {
  const db = await getDb();
  await db.query("INSERT INTO settings (key,value) VALUES ('quote_due_hours','48') ON CONFLICT (key) DO UPDATE SET value='48'");
  const rows = (await db.query<{ id: number; subject: string | null; body: string | null; ref: string | null }>(
    `SELECT e.id, m.subject, m.body_text AS body, e.client_ref AS ref FROM enquiries e
     JOIN LATERAL (SELECT subject, body_text FROM emails x WHERE x.enquiry_id=e.id AND x.direction='in' AND x.body_text IS NOT NULL
                   AND x.classification IN ('enquiry','followup','other') ORDER BY x.sent_at LIMIT 1) m ON true
     WHERE e.duplicate_of IS NULL AND e.enquiry_date >= current_date - 21
       AND NOT EXISTS (SELECT 1 FROM enquiry_rolls r WHERE r.enquiry_id=e.id)`)).rows;
  for (const r of rows) console.log(r.id, r.ref ?? "", (r.subject ?? "").slice(0, 50), "->", await readRollsInto(r.id, r.subject, r.body), "roll line(s)");
  process.exit(0);
})();
