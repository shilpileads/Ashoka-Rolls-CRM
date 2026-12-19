/**
 * Folds one enquiry into another: everything that belongs to it (quotations, POs, PIs, invoices, payments, mails, documents, challans, contacts, activity) moves to the other one,
 * and the emptied enquiry is hidden as a duplicate (it is kept, not deleted, so it can be undone).
 * `db` is the open database (anything with .query), so the mail import can call it inside its own run.
 */
type Db = { query: <T = any>(sql: string, params?: unknown[]) => Promise<{ rows: T[] }> };

export interface MergeUndo { from: number; into: number; tables: Record<string, (number | string)[]>; contacts: number[]; rolls: number[]; hadDuplicateOf: number | null }

export async function mergeEnquiryRows(db: Db, from: number, into: number, opts: { dropSourceRolls?: boolean } = {}): Promise<MergeUndo> {
  if (from === into) throw new Error("Pick two different enquiries.");
  const cols = (await db.query<{ table_name: string }>("SELECT table_name FROM information_schema.columns WHERE column_name='enquiry_id' AND table_schema='public'")).rows.map((r) => r.table_name);
  const undo: MergeUndo = { from, into, tables: {}, contacts: [], rolls: [], hadDuplicateOf: null };
  undo.hadDuplicateOf = (await db.query<{ d: number | null }>("SELECT duplicate_of AS d FROM enquiries WHERE id=$1", [from])).rows[0]?.d ?? null;
  for (const t of cols) {
    if (t === "enquiries" || t === "enquiry_rolls" || t === "enquiry_contacts" || t === "activity") continue;
    const hasId = (await db.query("SELECT 1 FROM information_schema.columns WHERE table_name=$1 AND column_name='id'", [t])).rows.length > 0;
    if (hasId) undo.tables[t] = (await db.query<{ id: number | string }>(`SELECT id FROM ${t} WHERE enquiry_id=$1`, [from])).rows.map((r) => r.id);
    await db.query(`UPDATE ${t} SET enquiry_id=$2 WHERE enquiry_id=$1`, [from, into]);
  }
  // contacts on the enquiry: only the ones the target does not have yet
  undo.contacts = (await db.query<{ contact_id: number }>("SELECT contact_id FROM enquiry_contacts WHERE enquiry_id=$1", [from])).rows.map((r) => r.contact_id);
  await db.query("DELETE FROM enquiry_contacts WHERE enquiry_id=$1 AND contact_id IN (SELECT contact_id FROM enquiry_contacts WHERE enquiry_id=$2)", [from, into]);
  await db.query("UPDATE enquiry_contacts SET enquiry_id=$2 WHERE enquiry_id=$1", [from, into]);
  // roller lines: moved (renumbered after the target's), or dropped when the quotation already carries the rollers
  if (opts.dropSourceRolls) {
    await db.query("DELETE FROM enquiry_rolls WHERE enquiry_id=$1 AND id NOT IN (SELECT roll_id FROM quote_lines WHERE roll_id IS NOT NULL)", [from]);
  }
  undo.rolls = (await db.query<{ id: number }>("SELECT id FROM enquiry_rolls WHERE enquiry_id=$1", [from])).rows.map((r) => r.id);
  await db.query("UPDATE enquiry_rolls SET enquiry_id=$2, line_no = line_no + COALESCE((SELECT max(line_no) FROM enquiry_rolls WHERE enquiry_id=$2),0) WHERE enquiry_id=$1", [from, into]);
  await db.query("UPDATE activity SET enquiry_id=$2 WHERE enquiry_id=$1", [from, into]);
  await db.query("INSERT INTO activity (enquiry_id, action, detail) VALUES ($1,'Another enquiry was merged into this one',$2)", [into, `enquiry ${from}: its mails, files and orders now sit here`]);
  await db.query("UPDATE enquiries SET duplicate_of=$2 WHERE id=$1", [from, into]);
  return undo;
}

export async function undoMergeEnquiry(db: Db, u: MergeUndo): Promise<void> {
  for (const [t, ids] of Object.entries(u.tables)) for (const id of ids) await db.query(`UPDATE ${t} SET enquiry_id=$1 WHERE id=$2 AND enquiry_id=$3`, [u.from, id, u.into]);
  for (const c of u.contacts) await db.query("UPDATE enquiry_contacts SET enquiry_id=$1 WHERE enquiry_id=$2 AND contact_id=$3", [u.from, u.into, c]).catch(() => undefined);
  for (const r of u.rolls) await db.query("UPDATE enquiry_rolls SET enquiry_id=$1 WHERE id=$2", [u.from, r]);
  await db.query("UPDATE enquiries SET duplicate_of=$2 WHERE id=$1", [u.from, u.hadDuplicateOf]);
}
