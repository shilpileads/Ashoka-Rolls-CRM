// READ-ONLY. Collects enquiry AR/ENQ/2026-27/0212 and everything that points to it, prints a summary, and saves a backup JSON (data/backup-enquiry-0212-2026-11-07.json). Deletes nothing.
// @ts-nocheck
import fs from "fs";
import { getDb } from "../src/lib/db";
(async () => {
  const db = await getDb();
  const e = (await db.query(`SELECT * FROM enquiries WHERE enquiry_no = 'AR/ENQ/2026-27/0212'`)).rows;
  if (!e.length) { console.log("enquiry not found"); process.exit(0); }
  const id = e[0].id;
  const tables = (await db.query(`SELECT table_name FROM information_schema.columns WHERE column_name='enquiry_id' AND table_schema='public' ORDER BY table_name`)).rows.map((r) => r.table_name);
  const out = { enquiry: e[0], related: {} };
  for (const t of tables) {
    const rows = (await db.query(`SELECT * FROM ${t} WHERE enquiry_id=$1`, [id])).rows;
    if (rows.length) out.related[t] = rows.map((r) => { const c = { ...r }; for (const k of Object.keys(c)) if (typeof c[k] === "string" && c[k].length > 400) c[k] = c[k].slice(0, 400) + "…"; return c; });
  }
  const dups = (await db.query(`SELECT id, enquiry_no FROM enquiries WHERE duplicate_of=$1`, [id])).rows;
  fs.writeFileSync("C:/AshokaRolls/data/backup-enquiry-0212-2026-11-07.json", JSON.stringify(out, null, 1));
  const ee = e[0];
  console.log("ENQUIRY", id, ee.enquiry_no, "|", ee.enquiry_date, "|", ee.source, "|", (ee.subject ?? "").slice(0, 90), "| stage:", ee.stage, "| status:", ee.status, "| client_id:", ee.client_id, "| manager:", ee.sales_manager_id);
  for (const [t, rows] of Object.entries(out.related)) console.log(" ", t.padEnd(24), rows.length, t === "emails" ? "-> " + rows.map((r) => (r.subject ?? "").slice(0, 50) + " [" + r.matched_by + "]").join(" | ") : "");
  console.log("  other enquiries marked duplicate of it:", dups.length);
  const cl = (await db.query(`SELECT id, name, in_tally FROM clients WHERE id=$1`, [ee.client_id])).rows[0];
  console.log("COMPANY on it:", JSON.stringify(cl), "| enquiries of that company:", (await db.query(`SELECT count(*)::int n FROM enquiries WHERE client_id=$1`, [ee.client_id])).rows[0].n);
  process.exit(0);
})();
