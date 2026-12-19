// Repairs the enquiry just made from Keryas Paper's mail of 12 Nov (a new request inside an older thread):
//  - the mail becomes its enquiry mail (classified "enquiry", a certain link)
//  - the rolls were wrongly taken from the OLD first mail of the thread; they are cleared and read again from the new mail only
// Dry run shows the current rolls; APPLY=1 writes. Undo: data/undo-keryas-rolls-2026-11-12.json (the old roll rows). Stop the app first.
// @ts-nocheck
import fs from "fs";
for (const l of fs.readFileSync("C:/AshokaRolls/app/.env.local", "utf8").split(String.fromCharCode(10))) { const m = l.trim().match(/^([A-Z0-9_]+)=(.*)$/); if (m && !process.env[m[1]]) process.env[m[1]] = m[2].replace(/^"|"$/g, ""); }
import { getDb } from "../src/lib/db";
(async () => {
  const db = await getDb(); const q = async (s: string, p: any[] = []) => (await db.query(s, p)).rows;
  const mid = "mid:004701dd7279$4dbeebb0$e93cc310$@keryaspaper.com";
  const m = (await q("SELECT gmail_msg_id, enquiry_id, thread_hex, classification, matched_by, inbox_status, subject, body_text FROM emails WHERE gmail_msg_id=$1", [mid]))[0];
  console.log("mail:", JSON.stringify({ enq: m?.enquiry_id, cls: m?.classification, by: m?.matched_by, st: m?.inbox_status }));
  if (!m?.enquiry_id) { console.log("the mail is not on an enquiry"); process.exit(0); }
  const e = m.enquiry_id;
  console.log("enquiry:", JSON.stringify(await q("SELECT id, enquiry_date::text d, enquiry_type t, jobwork_types jt, left(subject,70) subj, source FROM enquiries WHERE id=$1", [e])));
  const rolls = await q("SELECT id, line_no, roll_type, qty, coating, dia, fl, drawing_no FROM enquiry_rolls WHERE enquiry_id=$1 ORDER BY line_no", [e]);
  console.log("rolls now:", JSON.stringify(rolls));
  if (process.env.APPLY !== "1") { console.log("DRY RUN - nothing written"); process.exit(0); }
  fs.writeFileSync("C:/AshokaRolls/data/undo-keryas-rolls-2026-11-12.json", JSON.stringify({ enquiry: e, rolls, mail: { cls: m.classification, by: m.matched_by } }));
  await db.query("UPDATE emails SET classification='enquiry', matched_by='created' WHERE gmail_msg_id=$1", [mid]);
  await db.query("DELETE FROM enquiry_rolls WHERE enquiry_id=$1", [e]);
  const { readRollsInto } = await import("../src/lib/rollRead");
  const n = await readRollsInto(e, m.subject, m.body_text);
  console.log("rolls read again from the new mail only:", n);
  console.log("rolls now:", JSON.stringify(await q("SELECT line_no, roll_type, qty, coating, dia, fl, drawing_no FROM enquiry_rolls WHERE enquiry_id=$1 ORDER BY line_no", [e])));
  console.log("enquiry type now:", JSON.stringify(await q("SELECT enquiry_type t, jobwork_types jt FROM enquiries WHERE id=$1", [e])));
  process.exit(0);
})();
