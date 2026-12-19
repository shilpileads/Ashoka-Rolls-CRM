// Two repairs, both small and logged:
//  1. Keryas Paper: when the quotation action ran on 12 Nov it pulled the WHOLE thread onto the new enquiry. The mails written before the new request (before 12 Nov 12:41 +05:30) go back to the first enquiry (5578).
//  2. Smart Technika Car (RFQ 8376-10847ST Heidelberg): the AI had judged its mails "not an enquiry". Its verdict is cleared so the improved judge reads them again.
// Dry run by default; APPLY=1 writes. Undo for (1): data/undo-repair-threads-2026-11-14.json. Stop the app first.
// @ts-nocheck
import fs from "fs";
import { getDb } from "../src/lib/db";
(async () => {
  const db = await getDb(); const q = async (s: string, p: any[] = []) => (await db.query(s, p)).rows;
  const hex = "1a1af34b57ec1896", cutoff = "2026-11-12T07:41:56Z";
  const wrong = await q("SELECT gmail_msg_id id, sent_at::text at, enquiry_id enq FROM emails WHERE thread_hex=$1 AND enquiry_id=10957 AND sent_at < $2::timestamptz", [hex, cutoff]);
  console.log("Keryas mails to move back to the first enquiry (5578):", wrong.length, JSON.stringify(wrong.map((w) => w.at)));
  const smart = await q("SELECT gmail_msg_id id, ai_verdict, ai_why FROM emails WHERE thread_hex='1a19b0a970a2367f' AND direction='in'");
  console.log("Smart Technika mails to be judged again:", smart.length, JSON.stringify(smart.map((s) => s.ai_why)));
  if (process.env.APPLY !== "1") { console.log("DRY RUN - nothing written"); process.exit(0); }
  fs.writeFileSync("C:/AshokaRolls/data/undo-repair-threads-2026-11-14.json", JSON.stringify({ keryas: wrong, smart }));
  await db.transaction(async (tx) => {
    if (wrong.length) await tx.query("UPDATE emails SET enquiry_id=5578 WHERE thread_hex=$1 AND enquiry_id=10957 AND sent_at < $2::timestamptz", [hex, cutoff]);
    await tx.query("UPDATE emails SET ai_verdict=NULL, ai_why=NULL, ai_cat=NULL WHERE thread_hex='1a19b0a970a2367f' AND direction='in'");
  });
  console.log("DONE");
  process.exit(0);
})();
