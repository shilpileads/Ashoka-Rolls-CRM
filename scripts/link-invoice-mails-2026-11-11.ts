// For the 2,199 invoices whose real mailed PDF was found: remember the exact mail that carried it (invoices.mail_msg_id). Only certain links (the PDF itself contains the invoice number). Adds a column; writes nothing else.
// Undo: UPDATE invoices SET mail_msg_id=NULL. Stop the app first.
// @ts-nocheck
import fs from "fs";
import { getDb } from "../src/lib/db";
(async () => {
  const db = await getDb(); const q = async (s: string, p: any[] = []) => (await db.query(s, p)).rows;
  await db.query("ALTER TABLE invoices ADD COLUMN IF NOT EXISTS mail_msg_id text");
  const map = JSON.parse(fs.readFileSync("C:/AshokaRolls/data/real-invoice-pdf-map-2026-11-11.json", "utf8"));
  let n = 0;
  await db.transaction(async (tx) => {
    for (const m of map) {
      const a = (await tx.query("SELECT email_key FROM email_attachments WHERE id=$1", [m.att])).rows[0]; if (!a) continue;
      const r = await tx.query("UPDATE invoices SET mail_msg_id=$2 WHERE id=$1 AND mail_msg_id IS NULL", [m.invoice, a.email_key]); n += r.affectedRows ?? 1;
    }
  });
  console.log("invoices linked to their mail:", (await q("SELECT count(*) n FROM invoices WHERE mail_msg_id IS NOT NULL"))[0].n);
  process.exit(0);
})();
