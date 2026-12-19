// Sweep: open enquiries (still at "enquiry", never quoted, nothing sent by us, not a Tally placeholder) whose linked client mails are ALL vendor / mass mail / judged "not an enquiry".
// Dry run by default (lists per company); APPLY=1 bins them (restorable) and writes data/undo-sweep-2026-11-15.json. Stop the app first.
// @ts-nocheck
import fs from "fs";
import { getDb } from "../src/lib/db";
(async () => {
  const db = await getDb(); const q = async (s: string, p: any[] = []) => (await db.query(s, p)).rows;
  console.log("classification mix on open enquiry mails:", JSON.stringify(await q(`SELECT m.classification cls, m.ai_verdict v, count(*) n FROM emails m JOIN enquiries e ON e.id=m.enquiry_id
    WHERE e.duplicate_of IS NULL AND e.status='open' AND e.stage='enquiry' AND m.direction='in' GROUP BY 1,2 ORDER BY 3 DESC LIMIT 14`)));
  const rows = await q(`SELECT e.id, e.client_id, c.name client, e.enquiry_date::text d, left(e.subject,60) subj
    FROM enquiries e JOIN clients c ON c.id=e.client_id
    WHERE e.duplicate_of IS NULL AND e.status='open' AND e.stage='enquiry'
      AND NOT EXISTS (SELECT 1 FROM quotes x WHERE x.enquiry_id=e.id AND NOT x.is_test)
      AND NOT EXISTS (SELECT 1 FROM emails o WHERE o.enquiry_id=e.id AND o.direction='out')
      AND NOT EXISTS (SELECT 1 FROM invoices i WHERE i.enquiry_id=e.id)
      AND EXISTS (SELECT 1 FROM emails m WHERE m.enquiry_id=e.id AND m.direction='in')
      AND NOT EXISTS (SELECT 1 FROM emails m WHERE m.enquiry_id=e.id AND m.direction='in' AND COALESCE(m.classification,'') <> 'vendor' AND COALESCE(m.ai_verdict,'') <> 'not')
    ORDER BY c.name, e.enquiry_date DESC`);
  const by: Record<string, any[]> = {};
  for (const r of rows) (by[r.client] ||= []).push(r);
  console.log("enquiries that are only vendor/mass mail:", rows.length, "across", Object.keys(by).length, "companies");
  for (const [k, v] of Object.entries(by).slice(0, 40)) console.log(" ", k, "->", v.length, "|", v[0].subj);
  if (process.env.APPLY === "1") {
    fs.writeFileSync("C:/AshokaRolls/data/undo-sweep-2026-11-15.json", JSON.stringify(rows.map((r) => r.id)));
    await db.transaction(async (tx) => {
      for (const r of rows) {
        await tx.query("UPDATE enquiries SET duplicate_of=id, binned_at=now() WHERE id=$1", [r.id]);
        await tx.query("INSERT INTO activity (enquiry_id, action, detail) VALUES ($1,'Binned: not an enquiry','Only vendor / mass mail linked; made into an enquiry by the import')", [r.id]);
      }
    });
    console.log("DONE: binned", rows.length);
  }
  process.exit(0);
})();
