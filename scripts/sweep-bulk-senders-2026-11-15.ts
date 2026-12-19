// Bins open, never-quoted, never-answered, never-invoiced email enquiries whose FIRST inbound mail is from a clear bulk sender
// (marketplace alerts, exhibition / magazine mailers, "did you find the right machine", website-SEO pitches). Restorable (Bin).
// Dry run by default (per-company counts); APPLY=1 writes. Undo list: data/undo-bulk-2026-11-15.json. Stop the app first.
// Also (read-only) shows the Kerya "Draft work order" thread: which mails are linked to which enquiry.
// @ts-nocheck
import fs from "fs";
import { getDb } from "../src/lib/db";
(async () => {
  const db = await getDb(); const q = async (s: string, p: any[] = []) => (await db.query(s, p)).rows;
  const BULK = `(alert@machinio\\.com|@machinio\\.com|machineseeker\\.com|@exapro\\.|alibaba\\.com|paperoneshow\\.net|exhibitions?[0-9]*@|radeecalexhicon|meprinter|panalinks|mailchimp|sendgrid|newsletter|no-?reply|noreply|@email\\.|@mail[0-9]*\\.|campaign|webinar)`;
  const rows = await q(`SELECT e.id, c.name client, left(e.subject,50) subj, f.from_addr frm FROM enquiries e JOIN clients c ON c.id=e.client_id
    JOIN LATERAL (SELECT m.from_addr FROM emails m WHERE m.enquiry_id=e.id AND m.direction='in' ORDER BY m.sent_at LIMIT 1) f ON true
    WHERE e.duplicate_of IS NULL AND e.status='open' AND e.stage='enquiry' AND e.source LIKE 'Email%'
      AND NOT EXISTS (SELECT 1 FROM quotes x WHERE x.enquiry_id=e.id AND NOT x.is_test)
      AND NOT EXISTS (SELECT 1 FROM emails o WHERE o.enquiry_id=e.id AND o.direction='out')
      AND NOT EXISTS (SELECT 1 FROM invoices i WHERE i.enquiry_id=e.id)
      AND f.from_addr ~* $1
      AND NOT EXISTS (SELECT 1 FROM emails m WHERE m.enquiry_id=e.id AND m.direction='in' AND m.from_addr !~* $1)`, [BULK]);
  const by: Record<string, number> = {}; for (const r of rows) by[r.client] = (by[r.client] || 0) + 1;
  console.log("to bin:", rows.length, JSON.stringify(by));
  if (process.env.APPLY === "1") {
    fs.writeFileSync("C:/AshokaRolls/data/undo-bulk-2026-11-15.json", JSON.stringify(rows.map((r) => r.id)));
    await db.transaction(async (tx) => {
      for (const r of rows) {
        await tx.query("UPDATE enquiries SET duplicate_of=id, binned_at=now() WHERE id=$1", [r.id]);
        await tx.query("INSERT INTO activity (enquiry_id, action, detail) VALUES ($1,'Binned: not an enquiry','Mass mail / marketplace alert / exhibition mailer made into an enquiry by the import')", [r.id]);
      }
    });
    console.log("DONE: binned", rows.length);
  }
  console.log("\nKerya thread t:1881842420998669427:");
  console.log(JSON.stringify(await q(`SELECT left(gmail_msg_id,18) mid, sent_at::date::text d, direction dir, classification cls, enquiry_id enq, left(subject,50) subj FROM emails WHERE thread_id='t:1881842420998669427' ORDER BY sent_at`)));
  process.exit(0);
})();
