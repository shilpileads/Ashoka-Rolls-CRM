// Akhilesh Jain (company to confirm), client 1082:
//  - the two LarkAgent mass mails (enquiries 3184, 3188, from info@) are not enquiries: they are binned (restorable) and the two LarkAgent contacts are removed
//  - the company becomes "Al Fareji" (jain@alfareji.com; our quotation of 9 Oct 2024 for sink rollers went to him) and Akhilesh Jain is added as its contact
// Then LISTS (changes nothing) other open enquiries that look like the same kind of mass mail. Dry run by default; APPLY=1 writes. Undo: data/undo-akhilesh-2026-11-15.json. Stop the app first.
// @ts-nocheck
import fs from "fs";
import { getDb } from "../src/lib/db";
(async () => {
  const db = await getDb(); const q = async (s: string, p: any[] = []) => (await db.query(s, p)).rows;
  const cid = 1082;
  const co = (await q("SELECT id, name FROM clients WHERE id=$1", [cid]))[0];
  const enq = await q("SELECT id, source, left(subject,60) s FROM enquiries WHERE id IN (3184, 3188) AND client_id=$1 AND duplicate_of IS NULL", [cid]);
  const cts = await q("SELECT id, client_id, name, designation, email, phone, is_primary FROM contacts WHERE client_id=$1 AND lower(email) LIKE '%larkagent%'", [cid]);
  console.log("company:", JSON.stringify(co), "| spam enquiries to bin:", enq.length, "| LarkAgent contacts to remove:", cts.length);
  if (process.env.APPLY === "1" && co) {
    fs.writeFileSync("C:/AshokaRolls/data/undo-akhilesh-2026-11-15.json", JSON.stringify({ company: co, enquiries: enq.map((e) => e.id), contacts: cts }));
    await db.transaction(async (tx) => {
      for (const e of enq) { await tx.query("UPDATE enquiries SET duplicate_of=id, binned_at=now() WHERE id=$1", [e.id]); await tx.query("INSERT INTO activity (enquiry_id, action, detail) VALUES ($1,'Binned: not an enquiry','A mass marketing mail (LarkAgent Global Trade), made into an enquiry by the import')", [e.id]); }
      if (cts.length) await tx.query("DELETE FROM contacts WHERE id = ANY($1::int[])", [cts.map((c) => c.id)]);
      if (!(await tx.query("SELECT 1 FROM contacts WHERE client_id=$1 AND lower(email)='jain@alfareji.com'", [cid])).rows.length) await tx.query("INSERT INTO contacts (client_id, name, email, is_primary) VALUES ($1,'Akhilesh Jain','jain@alfareji.com',true)", [cid]);
      await tx.query("INSERT INTO client_aliases (client_id, alias) VALUES ($1,$2) ON CONFLICT DO NOTHING", [cid, co.name]);
      await tx.query("UPDATE clients SET name='Al Fareji', name_ok=true WHERE id=$1 AND NOT EXISTS (SELECT 1 FROM clients o WHERE lower(o.name)='al fareji' AND o.id<>$1)", [cid]);
    });
    console.log("DONE:", JSON.stringify(await q("SELECT id, name FROM clients WHERE id=$1", [cid])));
  }
  // the same kind of mass mail elsewhere: open enquiries still at 'enquiry', never quoted, whose newest mail from the client is a bulk / promotional sender or text
  const sus = await q(`SELECT e.id, c.name client, e.source, e.enquiry_date::text d, left(e.subject,64) subj, left(m.from_addr,40) frm
    FROM enquiries e JOIN clients c ON c.id=e.client_id JOIN emails m ON m.enquiry_id=e.id AND m.direction='in' AND m.sent_at = (SELECT min(x.sent_at) FROM emails x WHERE x.enquiry_id=e.id AND x.direction='in')
    WHERE e.duplicate_of IS NULL AND e.status='open' AND e.stage='enquiry' AND NOT EXISTS (SELECT 1 FROM quotes q WHERE q.enquiry_id=e.id AND NOT q.is_test)
      AND NOT EXISTS (SELECT 1 FROM emails o WHERE o.enquiry_id=e.id AND o.direction='out')
      AND (m.from_addr ~* '(noreply|no-reply|newsletter|mailer|campaign|news@|marketing@(?!ashokarolls)|larkagent|mailchimp|sendgrid|edm|bulk|promo|offers@)' OR m.ai_verdict='not' OR e.subject ~* '(unsubscribe|webinar|exhibition|thousands of|square meters|special offer|discount|seo |lead generation|digital marketing)')
    ORDER BY e.enquiry_date DESC LIMIT 40`);
  console.log("OTHER enquiries that look like mass mail (listed only, nothing changed):", sus.length);
  for (const r of sus.slice(0, 25)) console.log(" ", r.id, "|", r.client, "|", r.source, "|", r.d, "|", r.subj, "|", r.frm);
  process.exit(0);
})();
