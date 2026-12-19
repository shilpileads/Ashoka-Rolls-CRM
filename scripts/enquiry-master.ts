// Read-only: one row per live enquiry with everything the app holds on it, plus what is missing. Writes an Excel file.
//   npx tsx scripts/enquiry-master.ts <out.xlsx>
import ExcelJS from "exceljs";
import { query } from "@/lib/db";
const d10 = (v: unknown) => (v ? new Date(String(v)).toISOString().slice(0, 10) : "");
async function main() {
  const rows = await query<any>(`
    SELECT e.id, c.name AS company, coalesce(c.industry,'') AS industry, c.in_tally, e.enquiry_date, e.source, e.enquiry_type, coalesce(e.jobwork_types,'') AS jobkind, e.subject, e.stage, e.status, e.lost_reason, e.reviewed_at,
      (SELECT name FROM app_users u WHERE u.id=e.sales_manager_id) AS mgr,
      (SELECT string_agg(DISTINCT roll_type, ', ') FROM enquiry_rolls r WHERE r.enquiry_id=e.id AND coalesce(roll_type,'')<>'') AS rollers,
      (SELECT string_agg(coalesce(k.name,'')||CASE WHEN k.email IS NOT NULL THEN ' <'||k.email||'>' ELSE '' END, '; ') FROM (SELECT * FROM contacts WHERE client_id=c.id ORDER BY id LIMIT 3) k) AS contacts,
      (SELECT min(m.sent_at)::text FROM emails m WHERE m.enquiry_id=e.id AND m.direction='in' AND lower(m.classification) IN ('enquiry','followup')) AS enq_mail_date,
      (SELECT m.subject FROM emails m WHERE m.enquiry_id=e.id AND m.direction='in' AND lower(m.classification) IN ('enquiry','followup') ORDER BY m.sent_at LIMIT 1) AS enq_mail_subject,
      (SELECT count(*) FROM emails m WHERE m.enquiry_id=e.id)::int AS mails,
      (SELECT string_agg(x.quote_no||CASE WHEN x.revision>0 THEN ' Rev '||x.revision ELSE '' END||' ('||coalesce(x.quote_date::text,'')||')', '; ' ORDER BY x.quote_date, x.revision) FROM quotes x WHERE x.enquiry_id=e.id AND x.is_test IS NOT TRUE) AS quotations,
      (SELECT count(*) FROM emails m WHERE m.enquiry_id=e.id AND lower(m.classification) IN ('quotation','revised_quotation'))::int AS quote_mails,
      (SELECT string_agg(coalesce(p.po_no,'(no number)')||' ('||coalesce(p.po_date::text,'')||')', '; ') FROM purchase_orders p WHERE p.enquiry_id=e.id) AS pos,
      (SELECT string_agg(coalesce(p.pi_no,'')||' ('||coalesce(p.pi_date::text,'')||')', '; ') FROM proforma_invoices p WHERE p.enquiry_id=e.id) AS pis,
      (SELECT string_agg(coalesce(i.invoice_no,'')||' ('||coalesce(i.invoice_date::text,'')||', Rs '||coalesce(round(i.amount)::text,'')||')', '; ' ORDER BY i.invoice_date) FROM invoices i WHERE i.enquiry_id=e.id) AS invoices,
      (SELECT min(q.quote_date)::text FROM quotes q WHERE q.enquiry_id=e.id AND q.is_test IS NOT TRUE) AS q_min,
      (SELECT min(p.po_date)::text FROM purchase_orders p WHERE p.enquiry_id=e.id) AS po_min,
      (SELECT min(p.pi_date)::text FROM proforma_invoices p WHERE p.enquiry_id=e.id) AS pi_min,
      (SELECT min(i.invoice_date)::text FROM invoices i WHERE i.enquiry_id=e.id) AS inv_min,
      (SELECT count(*) FROM payments p WHERE p.enquiry_id=e.id)::int AS pays,
      (SELECT count(*) FROM documents d WHERE d.enquiry_id=e.id)::int AS docs,
      (SELECT string_agg(DISTINCT d.kind, ', ') FROM documents d WHERE d.enquiry_id=e.id) AS doc_kinds
    FROM enquiries e JOIN clients c ON c.id=e.client_id
    WHERE e.duplicate_of IS NULL AND e.binned_at IS NULL AND NOT c.hidden AND NOT c.not_a_company ORDER BY c.name, e.enquiry_date`);
  const glance: unknown[][] = [];
  const wb = new ExcelJS.Workbook(); const ws = wb.addWorksheet("Every enquiry", { views: [{ state: "frozen", ySplit: 1, xSplit: 1 }] });
  ws.columns = [["Company", 38], ["Industry", 16], ["Kind of record", 16], ["Enquiry date", 12], ["How it came", 18], ["Work type", 11], ["Job kind", 22], ["Roller type(s)", 30], ["Subject", 36], ["Stage", 11], ["Status", 9], ["Lost reason", 24], ["Sales manager", 14], ["Contact(s)", 34],
    ["Enquiry mail date", 12], ["Enquiry mail subject", 32], ["Mails linked", 8], ["Quotation(s)", 34], ["Quotation mails", 8], ["PO(s)", 24], ["PI(s)", 20], ["Invoice(s)", 34], ["Documents", 9], ["Document kinds", 20], ["Reviewed", 9], ["What is missing / out of order", 60], ["First quotation date", 12], ["First PO date", 12], ["First PI date", 12], ["First invoice date", 12]]
    .map(([header, width]) => ({ header: header as string, width: width as number }));
  for (const r of rows) {
    const tally = ["Tally", "Invoice (Credflow)"].includes(r.source); const miss: string[] = [];
    if (!r.enquiry_date) miss.push("date"); if (!r.rollers) miss.push("roller type");
    if (r.enquiry_type === "jobwork" && !r.jobkind) miss.push("job kind");
    if (!tally && !r.enq_mail_date && r.source?.startsWith("Email")) miss.push("enquiry mail not linked");
    if (!tally && !r.contacts) miss.push("contact");
    if (["quoted", "revised"].includes(r.stage) && !r.quotations) miss.push("quotation record");
    if (r.quotations && !r.quote_mails) miss.push("quotation mail");
    if (["po", "pi", "invoiced", "paid"].includes(r.stage) && r.stage === "po" && !r.pos) miss.push("PO");
    if (["invoiced", "paid"].includes(r.stage) && !r.invoices) miss.push("invoice");
    const ed = d10(r.enquiry_date); const order: string[] = [];
    const first = [r.q_min, r.po_min, r.pi_min, r.inv_min].filter(Boolean).sort()[0];
    if (ed && first && ed > first) order.push("enquiry date is after the first paper");
    if (r.po_min && r.q_min && r.po_min < r.q_min) order.push("PO before quotation");
    if (r.pi_min && r.po_min && r.pi_min < r.po_min) order.push("PI before PO");
    if (r.inv_min && r.po_min && r.inv_min < r.po_min) order.push("invoice before PO");
    if (r.inv_min && r.pi_min && r.inv_min < r.pi_min) order.push("invoice before PI");
    const rank: Record<string, number> = { enquiry: 0, quoted: 1, po: 2, pi: 3, invoiced: 4, paid: 5 };
    const ev = r.pays ? "paid" : r.inv_min ? "invoiced" : r.pi_min ? "pi" : r.po_min ? "po" : r.q_min || r.quote_mails ? "quoted" : "enquiry";
    if (!tally && r.stage in rank && rank[r.stage] > rank[ev]) order.push(`stage says ${r.stage} but papers show only ${ev}`);
    const row = [r.company, r.industry, tally ? "Tally sales record" : "Real enquiry", d10(r.enquiry_date), r.source, r.enquiry_type === "new_roll" ? "New roll" : "Job work", r.jobkind, r.rollers ?? "", r.subject ?? "", r.stage, r.status, r.lost_reason ?? "", r.mgr ?? "", r.contacts ?? "",
      d10(r.enq_mail_date), r.enq_mail_subject ?? "", r.mails, r.quotations ?? "", r.quote_mails, r.pos ?? "", r.pis ?? "", r.invoices ?? "", r.docs, r.doc_kinds ?? "", r.reviewed_at ? "yes" : "", [...miss, ...order].join(", "), d10(r.q_min), d10(r.po_min), d10(r.pi_min), d10(r.inv_min)];
    ws.addRow(row); if (order.length) glance.push([r.company, d10(r.enquiry_date), r.stage, r.subject ?? "", order.join("; "), d10(r.q_min), d10(r.po_min), d10(r.pi_min), d10(r.inv_min), r.mails, r.docs]);
  }
  ws.getRow(1).font = { bold: true, color: { argb: "FFFFFFFF" } }; ws.getRow(1).fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF7A1F2B" } };
  ws.autoFilter = { from: { row: 1, column: 1 }, to: { row: 1, column: 30 } };
  const g = wb.addWorksheet("Dates or stage out of order", { views: [{ state: "frozen", ySplit: 1 }] });
  g.columns = [["Company", 36], ["Enquiry date", 12], ["Stage", 10], ["Subject", 36], ["What does not fit", 54], ["First quotation", 12], ["First PO", 12], ["First PI", 12], ["First invoice", 12], ["Mails", 7], ["Documents", 9]].map(([header, width]) => ({ header: header as string, width: width as number }));
  glance.forEach((x) => g.addRow(x)); g.getRow(1).font = { bold: true };
  await wb.xlsx.writeFile(process.argv[2]);
  const real = rows.filter((r) => !["Tally", "Invoice (Credflow)"].includes(r.source));
  console.log(JSON.stringify({ rows: rows.length, real: real.length, real_missing_roller: real.filter((r) => !r.rollers).length, real_jobwork_no_kind: real.filter((r) => r.enquiry_type === "jobwork" && !r.jobkind).length, all_missing_roller: rows.filter((r) => !r.rollers).length }));
}
main().then(() => process.exit(0)).catch((e) => { console.log("ERR", String(e.message).slice(0, 400)); process.exit(1); });
