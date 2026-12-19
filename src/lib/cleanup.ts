import fs from "node:fs";
import { query, run } from "./db";
import { clearCache } from "./cache";

/** Enquiries the app made by itself from a promo / alert / offer mail: from an email, no quotation, no PO, no rollers, and a promo-looking subject or a junk sender company. */
export const JUNK_WHERE = `e.source ILIKE 'Email%' AND e.duplicate_of IS NULL
  AND NOT EXISTS (SELECT 1 FROM quotes q WHERE q.enquiry_id=e.id) AND NOT EXISTS (SELECT 1 FROM purchase_orders p WHERE p.enquiry_id=e.id)
  AND NOT EXISTS (SELECT 1 FROM proforma_invoices pi WHERE pi.enquiry_id=e.id) AND NOT EXISTS (SELECT 1 FROM invoices iv WHERE iv.enquiry_id=e.id)
  AND NOT EXISTS (SELECT 1 FROM enquiry_rolls r WHERE r.enquiry_id=e.id)
  AND (e.subject ~* '(cibil|alert|webinar|expo|exhibition|newsletter|offer|discount|freight|invitation|greetings|diwali|summit|auction|listing|cashback|survey|partner|introduction|unsubscribe)'
       OR EXISTS (SELECT 1 FROM clients c WHERE c.id=e.client_id AND (c.hidden OR COALESCE(c.not_a_company,false))))
  AND NOT EXISTS (SELECT 1 FROM clients c WHERE c.id=e.client_id AND (COALESCE(c.in_tally,false) OR EXISTS (SELECT 1 FROM enquiries e2 JOIN quotes q2 ON q2.enquiry_id=e2.id WHERE e2.client_id=c.id)))
  AND COALESCE(e.subject,'') !~* '(\\mrolls?\\M|rubber|grind|coating|re-?coat|drawing|rfq|quotation|quote\\M|requirement|enquiry for|inquiry for)'`;

export type JunkRow = { id: number; enquiry_no: string | null; enquiry_date: string | null; company: string | null; subject: string | null };

export async function listJunk(): Promise<JunkRow[]> {
  return query<JunkRow>(
    `SELECT e.id, e.enquiry_no, e.enquiry_date::text AS enquiry_date, c.name AS company, e.subject
     FROM enquiries e LEFT JOIN clients c ON c.id=e.client_id WHERE ${JUNK_WHERE} ORDER BY e.enquiry_date DESC, e.id DESC`);
}

/** Removes the chosen enquiries (only ones that STILL match the junk rule). Saves every row it removes in an undo file first. Mails stay; they are only unlinked. */
export async function removeJunk(ids: number[]): Promise<{ removed: number; skipped: number; undoFile: string }> {
  const still = await query<{ id: number }>(`SELECT e.id FROM enquiries e WHERE e.id = ANY($1::int[]) AND ${JUNK_WHERE}`, [ids]);
  const ok = still.map((r) => r.id);
  const undoDir = process.env.ASHOKA_DATA_DIR ?? process.cwd().replace(/[\/]app$/, "") + "/data"; // the data folder next to the app
  const undoFile = `${undoDir}/undo-junk-enquiries-${new Date().toISOString().replace(/[:.]/g, "-").slice(0, 19)}.json`;
  if (!ok.length) return { removed: 0, skipped: ids.length, undoFile };
  const tables = (await query<{ table_name: string }>("SELECT table_name FROM information_schema.columns WHERE column_name='enquiry_id' AND table_schema='public' AND table_name <> 'emails'")).map((r) => r.table_name);
  const backup: Record<string, unknown> = {
    enquiries: await query("SELECT * FROM enquiries WHERE id = ANY($1::int[])", [ok]),
    emails_links: await query("SELECT gmail_msg_id, enquiry_id, matched_by FROM emails WHERE enquiry_id = ANY($1::int[])", [ok]),
  };
  for (const t of tables) { const rows = await query(`SELECT * FROM ${t} WHERE enquiry_id = ANY($1::int[])`, [ok]); if (rows.length) backup[t] = rows; }
  fs.writeFileSync(/*turbopackIgnore: true*/ undoFile, JSON.stringify(backup));
  await run("UPDATE emails SET enquiry_id=NULL, matched_by='junk enquiry removed' WHERE enquiry_id = ANY($1::int[])", [ok]);
  for (const t of tables) await run(`DELETE FROM ${t} WHERE enquiry_id = ANY($1::int[])`, [ok]);
  await run("DELETE FROM enquiries WHERE id = ANY($1::int[])", [ok]);
  clearCache();
  return { removed: ok.length, skipped: ids.length - ok.length, undoFile };
}
