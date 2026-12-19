// The master sheet repeats a block of rows (LEG-n and LEG-(n+854)). Keep the first copy, move anything the second copy holds
// that the first lacks, and flag the second as a duplicate so it drops out of every count. Nothing is deleted.
import { getDb } from "../src/lib/db";
(async () => {
  const db = await getDb();
  await db.query("ALTER TABLE enquiries ADD COLUMN IF NOT EXISTS duplicate_of int REFERENCES enquiries(id) ON DELETE SET NULL");
  const pairs = (await db.query<{ a: number; b: number }>(`
    SELECT a.id AS a, b.id AS b FROM enquiries a JOIN enquiries b
      ON a.enquiry_no LIKE 'LEG-%' AND b.enquiry_no LIKE 'LEG-%'
     AND substring(b.enquiry_no from 5)::int - substring(a.enquiry_no from 5)::int = 854
     AND b.client_id = a.client_id AND b.enquiry_date IS NOT DISTINCT FROM a.enquiry_date
    WHERE b.duplicate_of IS NULL`)).rows;
  console.log("pairs to flag:", pairs.length);
  let moved = { quotes: 0, pos: 0, pis: 0, invs: 0, pays: 0, emails: 0, docs: 0 };
  const mv = async (sql: string, key: keyof typeof moved, a: number, b: number) => { const r = await db.query(sql, [a, b]); moved[key] += r.affectedRows ?? 0; };
  for (const { a, b } of pairs) {
    await mv("UPDATE quotes q SET enquiry_id=$1 WHERE q.enquiry_id=$2 AND NOT EXISTS (SELECT 1 FROM quotes x WHERE x.enquiry_id=$1 AND x.quote_no=q.quote_no AND x.revision=q.revision)", "quotes", a, b);
    await mv("UPDATE purchase_orders p SET enquiry_id=$1 WHERE p.enquiry_id=$2 AND NOT EXISTS (SELECT 1 FROM purchase_orders x WHERE x.enquiry_id=$1 AND x.po_no IS NOT DISTINCT FROM p.po_no AND x.value IS NOT DISTINCT FROM p.value)", "pos", a, b);
    await mv("UPDATE proforma_invoices p SET enquiry_id=$1 WHERE p.enquiry_id=$2 AND NOT EXISTS (SELECT 1 FROM proforma_invoices x WHERE x.enquiry_id=$1 AND x.pi_no IS NOT DISTINCT FROM p.pi_no)", "pis", a, b);
    await mv("UPDATE invoices i SET enquiry_id=$1 WHERE i.enquiry_id=$2 AND NOT EXISTS (SELECT 1 FROM invoices x WHERE x.enquiry_id=$1 AND x.invoice_no IS NOT DISTINCT FROM i.invoice_no)", "invs", a, b);
    await mv("UPDATE payments p SET enquiry_id=$1 WHERE p.enquiry_id=$2 AND NOT EXISTS (SELECT 1 FROM payments x WHERE x.enquiry_id=$1 AND x.paid_on IS NOT DISTINCT FROM p.paid_on AND x.amount IS NOT DISTINCT FROM p.amount)", "pays", a, b);
    await mv("UPDATE emails SET enquiry_id=$1 WHERE enquiry_id=$2", "emails", a, b);
    await mv("UPDATE documents SET enquiry_id=$1 WHERE enquiry_id=$2", "docs", a, b);
    await db.query("UPDATE enquiries SET duplicate_of=$1 WHERE id=$2", [a, b]);
  }
  console.log("moved to the first copy:", moved);
  const left = (await db.query<{ n: number }>(`
    SELECT count(*)::int n FROM enquiries a JOIN enquiries b ON b.client_id=a.client_id AND b.id>a.id AND b.duplicate_of IS NULL AND a.duplicate_of IS NULL
     AND b.enquiry_date IS NOT DISTINCT FROM a.enquiry_date AND left(coalesce(b.subject,''),40)=left(coalesce(a.subject,''),40) AND coalesce(a.subject,'')<>''`)).rows[0].n;
  console.log("other same client/date/subject pairs left for review:", left);
  const tot = (await db.query<{ n: number }>("SELECT count(*)::int n FROM enquiries WHERE duplicate_of IS NULL")).rows[0].n;
  console.log("enquiries counted now:", tot);
  process.exit(0);
})();
