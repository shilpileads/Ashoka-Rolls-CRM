import fs from "node:fs";
import { getDb } from "../src/lib/db";
(async () => {
  const db = await getDb();
  const undo: Record<string, unknown> = {};
  // 1. spelling duplicates of existing companies: move everything onto the existing company, hide the extra
  const merges: [string, string][] = [["SHREE PAWAN KRAFT PAPER MILL", "SHREE PAWAN KRAFT PAPER MILLS LLP"], ["Venkraft Paper Mills Pvt Ltd., Unit - 2", "VENKRAFT PAPER MILLS PVT LTD UNIT-2"], ["PINAX PAPER INDUSTRIES PVT LTD", "PINAX PAPER MILLS PRIVATE LIMITED"], ["RAMAA SHYAMA PAPERS PRIVATE LIMITED", "RAMAA SHYAMA PAPERS AND ENERGY LIMITED"]];
  const done: unknown[] = [];
  for (const [a, b] of merges) {
    const f = (await db.query<{ id: number }>("SELECT id FROM clients WHERE name=$1 AND NOT hidden LIMIT 1", [a])).rows[0];
    const t = (await db.query<{ id: number }>("SELECT id FROM clients WHERE name=$1 AND NOT hidden LIMIT 1", [b])).rows[0];
    if (!f || !t || f.id === t.id) continue;
    for (const tbl of ["enquiries", "emails", "contacts"]) { try { await db.query(`UPDATE ${tbl} SET client_id=$1 WHERE client_id=$2`, [t.id, f.id]); } catch { /* no client_id */ } }
    await db.query("UPDATE clients SET hidden=true, manual_hidden=true WHERE id=$1", [f.id]);
    done.push({ from: f.id, to: t.id, a, b });
  }
  undo.merged = done;
  // 2. not-a-company names and Ashoka itself
  const j = await db.query<{ id: number; name: string }>(
    `UPDATE clients SET hidden=true, manual_hidden=true WHERE NOT hidden AND COALESCE(tally_match,'')<>'exact'
       AND (name ~* 'ashoka rolls' OR name ~* '^(greetings|on (mon|tue|wed|thu|fri|sat|sun)|behalf|proposals|dgm)')
     RETURNING id, name`);
  undo.hidden = j.rows;
  // 3. leftover info@-only companies that now have no live enquiry
  const e = await db.query<{ id: number; name: string }>(
    `UPDATE clients c SET hidden=true, manual_hidden=true WHERE NOT hidden AND NOT in_tally
       AND EXISTS (SELECT 1 FROM emails m WHERE m.client_id=c.id AND m.mailbox='info')
       AND NOT EXISTS (SELECT 1 FROM emails m WHERE m.client_id=c.id AND COALESCE(m.mailbox,'marketing')<>'info')
       AND NOT EXISTS (SELECT 1 FROM enquiries q WHERE q.client_id=c.id AND q.duplicate_of IS NULL) RETURNING id, name`);
  undo.empty = e.rows;
  fs.writeFileSync("../data/info-company-clean-undo.json", JSON.stringify(undo));
  console.log("merged", done.length, "| junk/Ashoka hidden", j.rows.map((x) => x.name), "| empty hidden", e.rows.length);
  // 4. duplicate enquiries inside info@ (same company, same client ref or same subject, within 21 days): keep earliest, hide the rest
  const d = await db.query<{ keep: number; drop: number }>(
    `SELECT a.id AS keep, b.id AS drop FROM enquiries a JOIN enquiries b ON b.client_id=a.client_id AND b.id>a.id
       AND a.duplicate_of IS NULL AND b.duplicate_of IS NULL AND abs(b.enquiry_date - a.enquiry_date) <= 21
       AND ((a.client_ref IS NOT NULL AND a.client_ref=b.client_ref))
     WHERE EXISTS (SELECT 1 FROM emails m WHERE m.enquiry_id=b.id AND m.mailbox='info')
       AND NOT EXISTS (SELECT 1 FROM emails m WHERE m.enquiry_id=b.id AND COALESCE(m.mailbox,'marketing')<>'info')`);
  const seen = new Set<number>(); const moved: unknown[] = [];
  for (const r of d.rows) {
    if (seen.has(r.drop)) continue; seen.add(r.drop);
    for (const t of ["quotes", "purchase_orders", "proforma_invoices", "invoices", "payments", "documents", "emails", "activity"]) await db.query(`UPDATE ${t} SET enquiry_id=$1 WHERE enquiry_id=$2`, [r.keep, r.drop]);
    await db.query("UPDATE enquiries SET duplicate_of=$1 WHERE id=$2", [r.keep, r.drop]); moved.push(r);
  }
  fs.writeFileSync("../data/info-dup-enquiries-undo.json", JSON.stringify(moved));
  console.log("duplicate enquiries merged:", moved.length);
  process.exit(0);
})();
