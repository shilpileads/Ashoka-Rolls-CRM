// Finds duplicates left by overlapping mailboxes. Default: counts only.  --apply: merges exact duplicates (undo list written).
import fs from "node:fs";
import { getDb } from "../src/lib/db";
(async () => {
  const db = await getDb(); const apply = process.argv.includes("--apply");
  const q = async (sql: string, p: unknown[] = []) => (await db.query<any>(sql, p)).rows;
  const live = "e.duplicate_of IS NULL";
  // 1. enquiries: same company + same client request number (or same normalised subject) within 21 days
  const enq = await q(`SELECT a.id AS keep, b.id AS drop, 'ref' AS why FROM enquiries a JOIN enquiries b ON b.client_id=a.client_id AND b.id>a.id AND a.duplicate_of IS NULL AND b.duplicate_of IS NULL
       AND abs(b.enquiry_date-a.enquiry_date)<=21 AND a.client_ref IS NOT NULL AND a.client_ref=b.client_ref`);
  // 2. same quotation number on two live enquiries
  const qd = await q(`SELECT min(q.id) AS keep_q, array_agg(q.id ORDER BY q.id) AS ids, q.quote_no FROM quotes q JOIN enquiries e ON e.id=q.enquiry_id WHERE ${live} AND q.quote_no IS NOT NULL AND q.quote_no<>'' GROUP BY q.quote_no, q.revision HAVING count(*)>1`);
  const po = await q(`SELECT p.po_no, array_agg(p.id ORDER BY p.id) ids, count(*)::int n FROM purchase_orders p JOIN enquiries e ON e.id=p.enquiry_id WHERE ${live} AND p.po_no IS NOT NULL AND p.po_no<>'' GROUP BY e.client_id, p.po_no HAVING count(*)>1`);
  const pi = await q(`SELECT p.pi_no, array_agg(p.id ORDER BY p.id) ids FROM proforma_invoices p JOIN enquiries e ON e.id=p.enquiry_id WHERE ${live} AND p.pi_no IS NOT NULL AND p.pi_no<>'' GROUP BY e.client_id, p.pi_no HAVING count(*)>1`);
  const inv = await q(`SELECT p.invoice_no, array_agg(p.id ORDER BY p.id) ids FROM invoices p JOIN enquiries e ON e.id=p.enquiry_id WHERE ${live} AND p.invoice_no IS NOT NULL AND p.invoice_no<>'' GROUP BY e.client_id, p.invoice_no HAVING count(*)>1`);
  console.log(`duplicate enquiries (same company+request no. within 21 days): ${new Set(enq.map((x: any) => x.drop)).size}; quotation numbers on 2+ enquiries: ${qd.length}; PO numbers repeated: ${po.length}; PI numbers repeated: ${pi.length}; invoice numbers repeated: ${inv.length}`);
  if (!apply) { process.exit(0); }
  const undo: any = { enquiries: [], quotes: [], po: [], pi: [], inv: [] };
  const seen = new Set<number>();
  for (const r of enq) {
    if (seen.has(r.drop) || seen.has(r.keep)) continue; seen.add(r.drop);
    for (const t of ["quotes", "purchase_orders", "proforma_invoices", "invoices", "payments", "documents", "emails", "activity"]) await db.query(`UPDATE ${t} SET enquiry_id=$1 WHERE enquiry_id=$2`, [r.keep, r.drop]);
    await db.query("UPDATE enquiries SET duplicate_of=$1 WHERE id=$2", [r.keep, r.drop]); undo.enquiries.push(r);
  }
  for (const [rows, tbl, key] of [[po, "purchase_orders", "po"], [pi, "proforma_invoices", "pi"], [inv, "invoices", "inv"]] as const)
    for (const r of rows as any[]) { const extra = r.ids.slice(1); if (tbl === "invoices") await db.query("UPDATE payments SET invoice_id=$1 WHERE invoice_id = ANY($2::int[])", [r.ids[0], extra]); const del = await db.query(`DELETE FROM ${tbl} WHERE id = ANY($1::int[]) RETURNING *`, [extra]); undo[key].push(...del.rows); }
  for (const r of qd) { const extra = r.ids.slice(1); const del = await db.query("DELETE FROM quote_lines WHERE quote_id = ANY($1::int[]) RETURNING *", [extra]); const dq = await db.query("DELETE FROM quotes WHERE id = ANY($1::int[]) RETURNING *", [extra]); undo.quotes.push({ quotes: dq.rows, lines: del.rows }); }
  fs.writeFileSync("../data/dedupe-undo.json", JSON.stringify(undo));
  console.log(`merged enquiries ${undo.enquiries.length}; removed duplicate PO ${undo.po.length}, PI ${undo.pi.length}, invoices ${undo.inv.length}, quotations ${undo.quotes.length}`);
  process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });
