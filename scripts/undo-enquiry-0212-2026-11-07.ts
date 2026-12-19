// Puts enquiry AR/ENQ/2026-27/0212 back exactly as it was (from data/undo-enquiry-0212-2026-11-07.json). Stop the app first.
// @ts-nocheck
import fs from "fs";
import { getDb } from "../src/lib/db";
(async () => {
  const db = await getDb();
  const u = JSON.parse(fs.readFileSync("C:/AshokaRolls/data/undo-enquiry-0212-2026-11-07.json", "utf-8"));
  const ins = async (table, row) => {
    const cols = Object.keys(row);
    await db.query(`INSERT INTO ${table} (${cols.join(",")}) VALUES (${cols.map((_, i) => "$" + (i + 1)).join(",")}) ON CONFLICT DO NOTHING`, cols.map((c) => (row[c] !== null && typeof row[c] === "object" ? JSON.stringify(row[c]) : row[c])));
  };
  await ins("enquiries", u.enquiry);
  for (const a of u.audit) await ins("enquiry_audit", a);
  for (const m of u.mails) await db.query(`UPDATE emails SET enquiry_id=$2, matched_by=$3 WHERE gmail_msg_id=$1`, [m.gmail_msg_id, m.enquiry_id, m.matched_by]);
  console.log("restored enquiry", u.enquiry.id, "with", u.audit.length, "audit rows and", u.mails.length, "mail links");
  process.exit(0);
})();
