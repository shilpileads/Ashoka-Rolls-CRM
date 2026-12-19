// Puts back enquiries removed by the clean-up page, from an undo file: npx tsx scripts/undo-junk-enquiries.ts C:/AshokaRolls/data/undo-junk-enquiries-<time>.json
// Stop the app first (the database allows one process).
// @ts-nocheck
import fs from "fs";
import { getDb } from "../src/lib/db";
(async () => {
  const file = process.argv[2];
  if (!file) { console.log("give the undo file path"); process.exit(1); }
  const b = JSON.parse(fs.readFileSync(file, "utf-8"));
  const db = await getDb();
  const ins = async (table, row) => {
    const cols = Object.keys(row);
    await db.query(`INSERT INTO ${table} (${cols.join(",")}) VALUES (${cols.map((_, i) => "$" + (i + 1)).join(",")}) ON CONFLICT DO NOTHING`, cols.map((c) => (row[c] !== null && typeof row[c] === "object" ? JSON.stringify(row[c]) : row[c])));
  };
  for (const r of b.enquiries) await ins("enquiries", r);
  for (const [t, rows] of Object.entries(b)) if (!["enquiries", "emails_links"].includes(t)) for (const r of rows) await ins(t, r);
  for (const m of b.emails_links) await db.query("UPDATE emails SET enquiry_id=$2, matched_by=$3 WHERE gmail_msg_id=$1", [m.gmail_msg_id, m.enquiry_id, m.matched_by]);
  console.log("restored", b.enquiries.length, "enquiries");
  process.exit(0);
})();
