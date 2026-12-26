import { getDb } from "../db";

/** Removes everything a previous read of one mailbox file created, so it can be re-read with improved rules. */
export async function forgetFile(sourceFile: string) {
  const db = await getDb();
  await db.query("BEGIN");
  try {
    const keys = `SELECT gmail_msg_id FROM emails WHERE source_file=$1`;
    await db.query(`DELETE FROM quotes WHERE pdf_url IN (SELECT saved_path FROM email_attachments WHERE email_key IN (${keys}))`, [sourceFile]);
    await db.query(`DELETE FROM documents WHERE gmail_msg_id IN (${keys})`, [sourceFile]);
    await db.query(`DELETE FROM enquiries WHERE legacy_ref IN (SELECT 'mail:' || gmail_msg_id FROM emails WHERE source_file=$1)`, [sourceFile]);
    await db.query("DELETE FROM emails WHERE source_file=$1", [sourceFile]);
    await db.query(
      `DELETE FROM clients c WHERE c.customer_type='New Prospect'
         AND NOT EXISTS (SELECT 1 FROM enquiries e WHERE e.client_id=c.id) AND NOT EXISTS (SELECT 1 FROM emails m WHERE m.client_id=c.id)`);
    await db.query("COMMIT");
  } catch (e) {
    await db.query("ROLLBACK");
    throw e;
  }
}
