import { getDb } from "../src/lib/db";
(async () => {
  const db = await getDb();
  const q = async (t: string, sql: string) => { console.log("\n== " + t); console.table((await db.query(sql)).rows); };
  const LIVE = "e.duplicate_of IS NULL AND NOT c.hidden AND NOT c.not_a_company";
  await q("not-in-Tally companies with a PO / proforma / invoice / payment on an enquiry",
    `SELECT c.id, c.name, count(DISTINCT e.id) enq,
            count(DISTINCT po.id) pos, count(DISTINCT pi.id) pis, count(DISTINCT i.id) invoices, count(DISTINCT y.id) payments,
            max(i.invoice_date)::text last_invoice
     FROM clients c JOIN enquiries e ON e.client_id=c.id AND e.duplicate_of IS NULL
     LEFT JOIN purchase_orders po ON po.enquiry_id=e.id LEFT JOIN proforma_invoices pi ON pi.enquiry_id=e.id
     LEFT JOIN invoices i ON i.enquiry_id=e.id LEFT JOIN payments y ON y.enquiry_id=e.id
     WHERE NOT c.in_tally AND NOT c.hidden AND NOT c.not_a_company
     GROUP BY c.id, c.name HAVING count(po.id)+count(pi.id)+count(i.id)+count(y.id) > 0
     ORDER BY invoices DESC, pos DESC LIMIT 40`);
  await q("how many such companies",
    `SELECT count(*) n, count(*) FILTER (WHERE inv>0) with_invoice FROM (
       SELECT c.id, count(i.id) inv FROM clients c JOIN enquiries e ON e.client_id=c.id AND e.duplicate_of IS NULL
       LEFT JOIN purchase_orders po ON po.enquiry_id=e.id LEFT JOIN proforma_invoices pi ON pi.enquiry_id=e.id LEFT JOIN invoices i ON i.enquiry_id=e.id LEFT JOIN payments y ON y.enquiry_id=e.id
       WHERE NOT c.in_tally AND NOT c.hidden AND NOT c.not_a_company GROUP BY c.id HAVING count(po.id)+count(pi.id)+count(i.id)+count(y.id) > 0) x`);
  await q("proven duplicates: same quotation number on two live enquiries",
    `SELECT q.quote_no, c.name, string_agg(DISTINCT e.id::text, ',') enquiry_ids, count(DISTINCT e.id) n
     FROM quotes q JOIN enquiries e ON e.id=q.enquiry_id JOIN clients c ON c.id=e.client_id WHERE ${LIVE} AND q.quote_no NOT LIKE 'UNNUMBERED%'
     GROUP BY q.quote_no, c.name HAVING count(DISTINCT e.id) > 1 ORDER BY n DESC LIMIT 40`);
  await q("proven duplicates: same mail thread on two live enquiries (inbound client mails)",
    `SELECT c.name, m.thread_id, string_agg(DISTINCT e.id::text, ',') enquiry_ids, count(DISTINCT e.id) n, min(left(m.subject,50)) subj
     FROM emails m JOIN enquiries e ON e.id=m.enquiry_id JOIN clients c ON c.id=e.client_id
     WHERE ${LIVE} AND m.thread_id IS NOT NULL GROUP BY c.name, m.thread_id HAVING count(DISTINCT e.id) > 1 ORDER BY n DESC LIMIT 40`);
  process.exit(0);
})();
