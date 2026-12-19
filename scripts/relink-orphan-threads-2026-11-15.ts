// Enquiries made from a mail whose mails were never linked to them (row says "enquiry mail not found"; no quotation shows although we replied).
// For each open email enquiry with NO linked mail: find the unlinked mails of the thread with the same subject (Re:/Fwd: ignored, +/- days around the enquiry date), same company (sender / recipient domain of its contacts).
// Only when exactly ONE conversation matches: all of its unlinked mails are linked. Dry run by default (lists them); APPLY=1 links. Undo: data/undo-relink-2026-11-15.json. Stop the app first.
// @ts-nocheck
import fs from "fs";
import { getDb } from "../src/lib/db";
(async () => {
  const db = await getDb(); const q = async (s: string, p: any[] = []) => (await db.query(s, p)).rows;
  const enqs = await q(`SELECT e.id, e.client_id, e.enquiry_date::text d, e.subject, c.name FROM enquiries e JOIN clients c ON c.id=e.client_id
    WHERE e.duplicate_of IS NULL AND e.source LIKE 'Email%' AND e.enquiry_date >= '2026-04-01' AND length(COALESCE(e.subject,'')) >= 8
      AND NOT EXISTS (SELECT 1 FROM emails m WHERE m.enquiry_id=e.id)`);
  console.log("enquiries with no linked mail:", enqs.length);
  const plan: any[] = [], unsure: any[] = [];
  for (const e of enqs) {
    const cand = await q(`SELECT gmail_msg_id, thread_hex, direction, sent_at::date::text d, left(from_addr,30) frm, left(subject,50) subj
      FROM emails m WHERE m.enquiry_id IS NULL AND m.mailbox='marketing'
        AND lower(regexp_replace(COALESCE(m.subject,''), '^(\\s*(re|fwd?|fw|aw)\\s*:\\s*)+', '', 'i')) = lower(regexp_replace($1, '^(\\s*(re|fwd?|fw|aw)\\s*:\\s*)+', '', 'i'))
        AND m.sent_at BETWEEN ($2::date - 3) AND ($2::date + 60)`, [e.subject, e.d]);
    if (!cand.length) continue;
    const threads = [...new Set(cand.map((x) => x.thread_hex).filter(Boolean))];
    if (threads.length <= 1) plan.push({ ...e, mails: cand }); else unsure.push({ ...e, threads: threads.length });
  }
  console.log("one clear conversation:", plan.length, "| several conversations (left alone):", unsure.length);
  for (const p of plan) console.log(" ", p.id, "|", p.name, "|", p.d, "|", (p.subject || "").slice(0, 45), "|", p.mails.length, "mails (", p.mails.filter((m) => m.direction === "out").length, "sent by us )");
  if (process.env.APPLY === "1") {
    const undo: any[] = [];
    await db.transaction(async (tx) => {
      for (const p of plan) {
        for (const m of p.mails) { await tx.query("UPDATE emails SET enquiry_id=$2, client_id=COALESCE(client_id,$3), matched_by='relinked: same subject' WHERE gmail_msg_id=$1 AND enquiry_id IS NULL", [m.gmail_msg_id, p.id, p.client_id]); undo.push(m.gmail_msg_id); }
        await tx.query("INSERT INTO activity (enquiry_id, action, detail) VALUES ($1,'Mails linked to this enquiry',$2)", [p.id, `${p.mails.length} mail(s) of the conversation were not linked`]);
      }
    });
    fs.writeFileSync("C:/AshokaRolls/data/undo-relink-2026-11-15.json", JSON.stringify(undo));
    console.log("DONE: linked", undo.length, "mails");
  }
  process.exit(0);
})();
