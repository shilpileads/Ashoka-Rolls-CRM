// Svetopaper (svetopaper.com) is NPAO Svetogorsk PPM, client 339. Its mails and enquiries were filed under "R TECH" (195) and "Ashoka Rolls LLP" (899).
// Moves an enquiry only when every mail on it is to/from svetopaper or Ashoka itself. Writes an undo file.
import { getDb } from "../src/lib/db";
import fs from "node:fs";
(async () => {
  const db = await getDb();
  const q = async (sql: string, p: unknown[] = []) => (await db.query<any>(sql, p)).rows;
  const TARGET = 339;
  const enq = await q(`SELECT e.id, e.client_id, e.enquiry_date::text d, e.stage, e.status, e.enquiry_type, e.subject, c.name cname FROM enquiries e JOIN clients c ON c.id=e.client_id
     WHERE e.id IN (SELECT enquiry_id FROM emails WHERE lower(COALESCE(from_addr,'')||' '||COALESCE(to_addr,'')||' '||COALESCE(cc_addr,'')) LIKE '%svetopaper%' AND enquiry_id IS NOT NULL) AND e.client_id<>$1`, [TARGET]);
  const undo: any = { enquiries: [], contacts: [], mails: [] };
  for (const e of enq) {
    const mails = await q(`SELECT gmail_msg_id, from_addr, to_addr, subject FROM emails WHERE enquiry_id=$1`, [e.id]);
    const foreign = mails.filter((m: any) => !/svetopaper|ashokarolls|ashokaroll1|ashokapulp/i.test(`${m.from_addr} ${m.to_addr}`));
    console.log(`ENQ ${e.id} (${e.cname} #${e.client_id}) ${e.d} ${e.stage}/${e.status} ${e.enquiry_type} mails=${mails.length} foreign=${foreign.length} :: ${(mails[0]?.subject ?? e.subject ?? "").slice(0, 70)}`);
    if (foreign.length) { console.log("  skipped: has mail from someone else"); continue; }
    undo.enquiries.push({ id: e.id, client_id: e.client_id });
    await db.query("UPDATE enquiries SET client_id=$2 WHERE id=$1", [e.id, TARGET]);
  }
  const ml = await q("SELECT gmail_msg_id, client_id FROM emails WHERE lower(COALESCE(from_addr,'')||' '||COALESCE(to_addr,'')||' '||COALESCE(cc_addr,'')) LIKE '%svetopaper%' AND (client_id IS DISTINCT FROM $1)", [TARGET]);
  for (const m of ml) undo.mails.push({ id: m.gmail_msg_id, client_id: m.client_id });
  await db.query("UPDATE emails SET client_id=$1 WHERE lower(COALESCE(from_addr,'')||' '||COALESCE(to_addr,'')||' '||COALESCE(cc_addr,'')) LIKE '%svetopaper%'", [TARGET]);
  const cs = await q("SELECT id, client_id, name, email FROM contacts WHERE lower(email) LIKE '%svetopaper%' AND client_id<>$1", [TARGET]);
  for (const c of cs) { undo.contacts.push({ id: c.id, client_id: c.client_id }); await db.query("UPDATE contacts SET client_id=$2 WHERE id=$1", [c.id, TARGET]); }
  const nw = await q("UPDATE emails SET inbox_status='reply' WHERE lower(from_addr)='maxim.usov@svetopaper.com' AND direction='in' AND inbox_status IS NULL AND sent_at > now() - interval '3 days' AND enquiry_id IS NOT NULL RETURNING gmail_msg_id, enquiry_id");
  fs.writeFileSync("../data/sveto-remap-undo-2026-10-29.json", JSON.stringify(undo, null, 1));
  console.log("moved enquiries", undo.enquiries.map((x: any) => x.id).join(","), "| contacts", cs.map((c: any) => c.name).join(", "), "| mails re-pointed", ml.length, "| shown in Replies", nw.length);
  console.log("TARGET now", JSON.stringify(await q("SELECT (SELECT count(*)::int FROM enquiries WHERE client_id=$1) enq, (SELECT count(*)::int FROM contacts WHERE client_id=$1) con, (SELECT count(*)::int FROM emails WHERE client_id=$1) mails", [TARGET])));
  process.exit(0);
})();
