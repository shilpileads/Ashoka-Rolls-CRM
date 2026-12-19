// READ-ONLY data audit: what is wrong in the app's records. Changes nothing. Writes data/data-audit-2026-11-09.md. Stop the app first (the database allows one process).
// @ts-nocheck
import fs from "fs";
import { getDb } from "../src/lib/db";

(async () => {
  const db = await getDb();
  const out: string[] = [];
  const q = async (sql: string, p: unknown[] = []) => (await db.query(sql, p)).rows;
  const sect = async (title: string, countSql: string, sampleSql: string) => {
    const n = (await q(countSql))[0]?.n ?? 0;
    out.push(`\n## ${title}: ${n}`);
    if (n > 0) for (const r of await q(sampleSql)) out.push("  - " + Object.values(r).map((v) => String(v ?? "-").replace(/\s+/g, " ").slice(0, 70)).join(" | "));
    console.log(`${title}: ${n}`);
  };
  const t = (await q(`SELECT (SELECT count(*) FROM enquiries) e, (SELECT count(*) FROM quotes WHERE NOT is_test) q, (SELECT count(*) FROM purchase_orders) po, (SELECT count(*) FROM proforma_invoices) pi, (SELECT count(*) FROM invoices) inv, (SELECT count(*) FROM payments) pay, (SELECT count(*) FROM clients WHERE NOT COALESCE(hidden,false)) c`))[0];
  out.push(`# Data audit 2026-11-09\nTotals: ${t.e} enquiries, ${t.q} quotations, ${t.po} POs, ${t.pi} proformas, ${t.inv} invoices, ${t.pay} payments, ${t.c} companies`);
  console.log("TOTALS", JSON.stringify(t));

  await sect("1. The same PI number twice on one enquiry",
    `SELECT count(*)::int n FROM (SELECT enquiry_id, pi_no FROM proforma_invoices WHERE pi_no IS NOT NULL GROUP BY 1,2 HAVING count(*)>1) x`,
    `SELECT c.name, e.enquiry_no, x.pi_no, x.k FROM (SELECT enquiry_id, pi_no, count(*) k FROM proforma_invoices WHERE pi_no IS NOT NULL GROUP BY 1,2 HAVING count(*)>1) x JOIN enquiries e ON e.id=x.enquiry_id LEFT JOIN clients c ON c.id=e.client_id LIMIT 6`);
  await sect("2. The same PO number twice on one enquiry",
    `SELECT count(*)::int n FROM (SELECT enquiry_id, po_no FROM purchase_orders WHERE po_no IS NOT NULL GROUP BY 1,2 HAVING count(*)>1) x`,
    `SELECT c.name, e.enquiry_no, x.po_no, x.k FROM (SELECT enquiry_id, po_no, count(*) k FROM purchase_orders WHERE po_no IS NOT NULL GROUP BY 1,2 HAVING count(*)>1) x JOIN enquiries e ON e.id=x.enquiry_id LEFT JOIN clients c ON c.id=e.client_id LIMIT 6`);
  await sect("3. The same invoice number twice on one enquiry",
    `SELECT count(*)::int n FROM (SELECT enquiry_id, invoice_no FROM invoices WHERE invoice_no IS NOT NULL GROUP BY 1,2 HAVING count(*)>1) x`,
    `SELECT c.name, e.enquiry_no, x.invoice_no, x.k FROM (SELECT enquiry_id, invoice_no, count(*) k FROM invoices WHERE invoice_no IS NOT NULL GROUP BY 1,2 HAVING count(*)>1) x JOIN enquiries e ON e.id=x.enquiry_id LEFT JOIN clients c ON c.id=e.client_id LIMIT 6`);
  await sect("4. POs / PIs / invoices whose number is junk or missing (VERSION, blank, a single letter)",
    `SELECT (SELECT count(*) FROM purchase_orders WHERE po_no IS NULL OR po_no ~* '^(version|na|n/a|-|\\.|po)$' OR length(po_no)<3) + (SELECT count(*) FROM proforma_invoices WHERE pi_no IS NULL OR pi_no ~* '^(version|na|n/a|-|\\.|pi)$' OR length(pi_no)<3) + (SELECT count(*) FROM invoices WHERE invoice_no IS NULL OR invoice_no ~* '^(version|na|n/a|-|\\.)$' OR length(invoice_no)<3) AS n`,
    `SELECT 'PO' k, c.name, po.po_no, po.po_date::text FROM purchase_orders po JOIN enquiries e ON e.id=po.enquiry_id LEFT JOIN clients c ON c.id=e.client_id WHERE po.po_no IS NULL OR po.po_no ~* '^(version|na|n/a|-|\\.|po)$' OR length(po.po_no)<3 LIMIT 6`);
  await sect("5. Quotations with a placeholder number (UNNUMBERED-…, MAIL/…) or no lines at all",
    `SELECT count(*)::int n FROM quotes q WHERE NOT q.is_test AND (q.quote_no ILIKE 'UNNUMBERED%' OR q.quote_no ILIKE 'MAIL/%' OR NOT EXISTS (SELECT 1 FROM quote_lines l WHERE l.quote_id=q.id))`,
    `SELECT c.name, q.quote_no, q.quote_date::text, q.status FROM quotes q JOIN enquiries e ON e.id=q.enquiry_id LEFT JOIN clients c ON c.id=e.client_id WHERE NOT q.is_test AND (q.quote_no ILIKE 'UNNUMBERED%' OR q.quote_no ILIKE 'MAIL/%' OR NOT EXISTS (SELECT 1 FROM quote_lines l WHERE l.quote_id=q.id)) ORDER BY q.quote_date DESC LIMIT 6`);
  await sect("6. Journey out of order: a PO dated BEFORE the first quotation",
    `SELECT count(*)::int n FROM enquiries e WHERE EXISTS (SELECT 1 FROM purchase_orders po WHERE po.enquiry_id=e.id AND po.po_date < (SELECT min(quote_date) FROM quotes q WHERE q.enquiry_id=e.id AND NOT q.is_test))`,
    `SELECT c.name, e.enquiry_no, (SELECT min(po_date)::text FROM purchase_orders WHERE enquiry_id=e.id) po, (SELECT min(quote_date)::text FROM quotes WHERE enquiry_id=e.id AND NOT is_test) q FROM enquiries e LEFT JOIN clients c ON c.id=e.client_id WHERE EXISTS (SELECT 1 FROM purchase_orders po WHERE po.enquiry_id=e.id AND po.po_date < (SELECT min(quote_date) FROM quotes q WHERE q.enquiry_id=e.id AND NOT q.is_test)) LIMIT 6`);
  await sect("7. Journey out of order: an invoice dated BEFORE the PO",
    `SELECT count(*)::int n FROM enquiries e WHERE EXISTS (SELECT 1 FROM invoices i WHERE i.enquiry_id=e.id AND i.invoice_date < (SELECT min(po_date) FROM purchase_orders p WHERE p.enquiry_id=e.id))`,
    `SELECT c.name, e.enquiry_no, (SELECT min(invoice_date)::text FROM invoices WHERE enquiry_id=e.id) inv, (SELECT min(po_date)::text FROM purchase_orders WHERE enquiry_id=e.id) po FROM enquiries e LEFT JOIN clients c ON c.id=e.client_id WHERE EXISTS (SELECT 1 FROM invoices i WHERE i.enquiry_id=e.id AND i.invoice_date < (SELECT min(po_date) FROM purchase_orders p WHERE p.enquiry_id=e.id)) LIMIT 6`);
  await sect("8. Probably NOT enquiries: made by the app from a promo / alert / offer mail (no quotation, PO, rollers or documents)",
    `SELECT count(*)::int n FROM enquiries e WHERE e.source ILIKE 'Email%' AND e.duplicate_of IS NULL AND NOT EXISTS (SELECT 1 FROM quotes q WHERE q.enquiry_id=e.id) AND NOT EXISTS (SELECT 1 FROM purchase_orders p WHERE p.enquiry_id=e.id) AND NOT EXISTS (SELECT 1 FROM enquiry_rolls r WHERE r.enquiry_id=e.id) AND (e.subject ~* '(cibil|alert|webinar|expo|exhibition|newsletter|offer|discount|freight|invitation|greetings|diwali|summit|auction|listing|cashback|survey|partner|introduction|unsubscribe)' OR EXISTS (SELECT 1 FROM clients c WHERE c.id=e.client_id AND (c.hidden OR COALESCE(c.not_a_company,false))))`,
    `SELECT c.name, e.enquiry_no, e.enquiry_date::text, e.subject FROM enquiries e LEFT JOIN clients c ON c.id=e.client_id WHERE e.source ILIKE 'Email%' AND e.duplicate_of IS NULL AND NOT EXISTS (SELECT 1 FROM quotes q WHERE q.enquiry_id=e.id) AND NOT EXISTS (SELECT 1 FROM purchase_orders p WHERE p.enquiry_id=e.id) AND NOT EXISTS (SELECT 1 FROM enquiry_rolls r WHERE r.enquiry_id=e.id) AND (e.subject ~* '(cibil|alert|webinar|expo|exhibition|newsletter|offer|discount|freight|invitation|greetings|diwali|summit|auction|listing|cashback|survey|partner|introduction|unsubscribe)' OR EXISTS (SELECT 1 FROM clients c2 WHERE c2.id=e.client_id AND (c2.hidden OR COALESCE(c2.not_a_company,false)))) ORDER BY e.enquiry_date DESC LIMIT 8`);
  await sect("9. Enquiries with no sales manager (open ones, not from the Tally import)",
    `SELECT count(*)::int n FROM enquiries e WHERE e.sales_manager_id IS NULL AND e.status='open' AND e.duplicate_of IS NULL AND COALESCE(e.source,'') <> 'Tally'`,
    `SELECT c.name, e.enquiry_no, e.enquiry_date::text, e.stage FROM enquiries e LEFT JOIN clients c ON c.id=e.client_id WHERE e.sales_manager_id IS NULL AND e.status='open' AND e.duplicate_of IS NULL AND COALESCE(e.source,'') <> 'Tally' ORDER BY e.enquiry_date DESC LIMIT 6`);
  await sect("10. Mails filed on an enquiry only by the old 'latest enquiry' guess",
    `SELECT count(*)::int n FROM emails WHERE mailbox='marketing' AND enquiry_id IS NOT NULL AND matched_by LIKE '%latest_enquiry%'`,
    `SELECT matched_by, count(*) FROM emails WHERE mailbox='marketing' AND enquiry_id IS NOT NULL AND matched_by LIKE '%latest_enquiry%' GROUP BY 1 ORDER BY 2 DESC LIMIT 6`);
  await sect("11. Companies that look like the same company twice (same name ignoring capitals / LLP / Pvt Ltd)",
    `SELECT count(*)::int n FROM (SELECT regexp_replace(lower(name), '[^a-z0-9]|pvt|ltd|llp|private|limited', '', 'g') k FROM clients WHERE NOT COALESCE(hidden,false) GROUP BY 1 HAVING count(*)>1 AND length(regexp_replace(lower(max(name)), '[^a-z0-9]|pvt|ltd|llp|private|limited', '', 'g'))>3) x`,
    `SELECT string_agg(name, '  /  ') names FROM clients WHERE NOT COALESCE(hidden,false) GROUP BY regexp_replace(lower(name), '[^a-z0-9]|pvt|ltd|llp|private|limited', '', 'g') HAVING count(*)>1 LIMIT 8`);
  await sect("12. Companies with no contact (no email or phone on file) that have a quotation",
    `SELECT count(*)::int n FROM clients c WHERE NOT COALESCE(c.hidden,false) AND EXISTS (SELECT 1 FROM enquiries e JOIN quotes q ON q.enquiry_id=e.id WHERE e.client_id=c.id AND NOT q.is_test) AND NOT EXISTS (SELECT 1 FROM contacts ct WHERE ct.client_id=c.id AND (ct.email IS NOT NULL OR ct.phone IS NOT NULL))`,
    `SELECT c.name FROM clients c WHERE NOT COALESCE(c.hidden,false) AND EXISTS (SELECT 1 FROM enquiries e JOIN quotes q ON q.enquiry_id=e.id WHERE e.client_id=c.id AND NOT q.is_test) AND NOT EXISTS (SELECT 1 FROM contacts ct WHERE ct.client_id=c.id AND (ct.email IS NOT NULL OR ct.phone IS NOT NULL)) LIMIT 6`);
  fs.writeFileSync("C:/AshokaRolls/data/data-audit-2026-11-09.md", out.join("\n"));
  process.exit(0);
})();
