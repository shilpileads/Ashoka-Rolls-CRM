// Puts everything back as it was before orphan-quotes-apply.ts (reads data/orphan-quotes-undo-2026-11-03.json).
// @ts-nocheck
import { getDb } from "../src/lib/db";
import fs from "node:fs";
(async () => {
  const u = JSON.parse(fs.readFileSync("../data/orphan-quotes-undo-2026-11-03.json", "utf8"));
  const db = await getDb();
  await db.query("BEGIN");
  for (const m of u.mails) await db.query("UPDATE emails SET enquiry_id=NULL, client_id=$2, inbox_status=$3 WHERE gmail_msg_id=$1", [m.id, m.client_id, m.inbox_status]);
  if (u.documents.length) await db.query("DELETE FROM documents WHERE id = ANY($1::int[])", [u.documents]);
  if (u.quotes.length) { await db.query("DELETE FROM quote_lines WHERE quote_id = ANY($1::int[])", [u.quotes]); await db.query("DELETE FROM quotes WHERE id = ANY($1::int[])", [u.quotes]); }
  if (u.enquiries.length) { await db.query("DELETE FROM activity WHERE enquiry_id = ANY($1::int[])", [u.enquiries]); await db.query("DELETE FROM enquiries WHERE id = ANY($1::int[])", [u.enquiries]); }
  if (u.contacts.length) await db.query("DELETE FROM contacts WHERE id = ANY($1::int[])", [u.contacts]);
  if (u.clients.length) await db.query("DELETE FROM clients WHERE id = ANY($1::int[])", [u.clients]);
  await db.query("COMMIT");
  console.log("undone");
  process.exit(0);
})();
