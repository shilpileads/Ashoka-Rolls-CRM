import ExcelJS from "exceljs";
import { query } from "@/lib/db";
import { clientRows, trackerRows } from "@/lib/tracker";
import { parseFilters } from "@/lib/filters";

export const dynamic = "force-dynamic";

type Row = Record<string, unknown>;

async function dataset(what: string, sp: URLSearchParams): Promise<{ title: string; rows: Row[] }> {
  const w: string[] = [];
  const p: unknown[] = [];
  const add = (cond: string, v: unknown) => { p.push(v); w.push(cond.replace("$$", `$${p.length}`)); };

  if (what === "clients") {
    if (sp.getAll("location").length) add("c.serviced_from = ANY($$::text[])", sp.getAll("location"));
    if (sp.getAll("market").length) add("c.market_type = ANY($$::text[])", sp.getAll("market"));
    if (sp.get("ctype")) add("c.customer_type = $$", sp.get("ctype"));
    w.push("NOT c.hidden");
    if (sp.get("tally") === "in") w.push("c.in_tally");
    if (sp.get("tally") === "out") w.push("(NOT c.in_tally AND NOT c.not_a_company)");
    const ld = sp.get("lead");
    if (ld === "check") w.push("(NOT c.in_tally AND c.not_a_company)");
    if (ld === "new") w.push("(NOT c.in_tally AND NOT c.not_a_company AND c.id NOT IN (SELECT candidate_client_id FROM tally_suggestions WHERE status='pending'))");
    if (ld === "match") w.push("(NOT c.in_tally AND c.id IN (SELECT candidate_client_id FROM tally_suggestions WHERE status='pending'))");
    if (sp.get("q")) add("name_match(c.name, $$)", `%${sp.get("q")}%`);
    const rows = await query<Row>(
      `SELECT c.name AS "Client", c.client_code AS "Client ID", c.customer_type AS "Customer type", c.market_type AS "Market", c.serviced_from AS "Serviced from",
              c.segment AS "Segment", c.address AS "Address", c.city AS "City", c.state AS "State", c.industry AS "Industry",
              (SELECT string_agg(DISTINCT ct.name, '; ') FROM contacts ct WHERE ct.client_id=c.id) AS "Contacts",
              (SELECT string_agg(DISTINCT ct.email, '; ') FROM contacts ct WHERE ct.client_id=c.id AND ct.email<>'') AS "Emails",
              (SELECT string_agg(DISTINCT ct.phone, '; ') FROM contacts ct WHERE ct.client_id=c.id AND ct.phone<>'') AS "Phones",
              (SELECT count(*)::int FROM enquiries e WHERE e.client_id=c.id) AS "Enquiries",
              (SELECT count(*)::int FROM enquiries e WHERE e.client_id=c.id AND e.status='won') AS "Orders won",
              c.drive_folder_url AS "Documents folder"
       FROM clients c ${w.length ? "WHERE " + w.join(" AND ") : ""} ORDER BY c.name`, p);
    return { title: "Clients", rows };
  }
  if (what === "tracker" || what === "clientmaster") {
    const obj: Record<string, string | string[]> = {};
    for (const k of new Set([...sp.keys()])) { const v = sp.getAll(k); obj[k] = v.length > 1 ? v : v[0]; }
    const { f } = parseFilters(obj);
    f.from = sp.get("from") ?? f.from; f.to = sp.get("to") ?? f.to;
    if (what === "clientmaster") {
      const { rows } = await clientRows(f, { q: sp.get("q") ?? undefined, limit: 100000 });
      return { title: "Client master", rows: rows.map((r) => ({
        "Client": r.name, "Client ID": r.client_code, "Location": r.location, "Market": r.market, "Tally status": r.ctype, "Industry": r.industry, "State": r.state,
        "Main manager": r.manager, "Enquiries": r.enquiries, "Open": r.open, "Won": r.won, "First enquiry": r.first_enquiry, "Last enquiry": r.last_enquiry,
        "Quoted": r.quoted, "Orders won": r.won_value, "Invoiced": r.invoiced, "Received": r.received, "Contacts": r.contacts, "Emails": r.mails, "Last email": r.last_mail,
      })) };
    }
    const { rows } = await trackerRows(f, { q: sp.get("q") ?? undefined, stage: sp.get("stage") ?? undefined, limit: 100000 });
    return { title: "Client tracker", rows: rows.map((r) => ({
      "Client": r.client, "Client ID": r.client_code, "Location": r.location, "Market": r.market, "Tally status": r.ctype, "Industry": r.industry,
      "Enquiry no.": r.enquiry_no, "Enquiry date": r.enquiry_date, "Enquiry type": r.enquiry_type, "Jobwork type": r.jobwork_types, "Sales manager": r.manager, "Subject": r.subject,
      "Roller": r.roll_type, "Coating": r.coating, "Dia (mm)": r.dia, "FL (mm)": r.fl, "Qty": r.qty,
      "Quote 1 no.": r.q1_no, "Quote 1 date": r.q1_date, "Quote 1 value": r.q1_val,
      "Revised quote no.": r.q2_no, "Revised date": r.q2_date, "Revised value": r.q2_val,
      "PO no.": r.po_no, "PO date": r.po_date, "PO value": r.po_val, "PI no.": r.pi_no, "PI amount": r.pi_amt,
      "Invoice no.": r.inv_no, "Invoice date": r.inv_date, "Invoice amount": r.inv_amt, "Payment date": r.paid_on, "Payment amount": r.paid_amt,
      "Stage": r.stage, "Status": r.status, "Next follow-up": r.next_followup, "Lost reason": r.lost_reason, "Emails": r.mails, "Documents": r.docs,
    })) };
  }
  if (what === "nottally") {
    const rows = await query<Row>(
      `SELECT c.name AS "Company", c.serviced_from AS "Location", c.market_type AS "Market", count(e.id)::int AS "Enquiries",
              min(e.enquiry_date)::text AS "First enquiry", max(e.enquiry_date)::text AS "Last enquiry",
              (SELECT count(*)::int FROM quotes q JOIN enquiries e2 ON e2.id=q.enquiry_id WHERE e2.client_id=c.id) AS "Quotes",
              (SELECT count(*)::int FROM emails m WHERE m.client_id=c.id) AS "Emails",
              (SELECT string_agg(DISTINCT ct.name, '; ') FROM contacts ct WHERE ct.client_id=c.id) AS "Contacts",
              (SELECT string_agg(DISTINCT ct.email, '; ') FROM contacts ct WHERE ct.client_id=c.id AND ct.email<>'') AS "Emails of contacts",
              (SELECT string_agg(DISTINCT ct.phone, '; ') FROM contacts ct WHERE ct.client_id=c.id AND ct.phone<>'') AS "Phones"
       FROM clients c JOIN enquiries e ON e.client_id=c.id WHERE NOT c.in_tally
       GROUP BY c.id ORDER BY count(e.id) DESC`);
    return { title: "Enquired not in Tally", rows };
  }
  if (what === "contacts") {
    const rows = await query<Row>(
      `SELECT c.name AS "Company", c.serviced_from AS "Location", c.market_type AS "Market", c.city AS "City", c.state AS "State",
              ct.name AS "Name", ct.designation AS "Designation", ct.email AS "Email", ct.email2 AS "Email 2", ct.phone AS "Phone", ct.phone2 AS "Phone 2",
              CASE WHEN ct.is_primary THEN 'Yes' ELSE '' END AS "Main contact", c.gst_no AS "Company GST"
       FROM contacts ct JOIN clients c ON c.id = ct.client_id ORDER BY c.name, ct.is_primary DESC, ct.name`);
    return { title: "Contacts", rows };
  }
  if (what === "quotes") {
    const rows = await query<Row>(
      `SELECT q.quote_no AS "Quote no.", q.revision AS "Revision", q.quote_date::text AS "Date", q.status AS "Status", c.name AS "Client",
              e.enquiry_no AS "Enquiry", e.enquiry_type AS "Type", u.name AS "Sales manager", q.subtotal::float8 AS "Value ex GST", q.gst_pct::float8 AS "GST %",
              q.validity AS "Validity", q.delivery AS "Delivery", q.rate_terms AS "Rate terms", q.payment_terms AS "Payment terms",
              ab.name AS "Approved by", q.sent_to AS "Sent to"
       FROM quotes q JOIN enquiries e ON e.id=q.enquiry_id JOIN clients c ON c.id=e.client_id
       LEFT JOIN app_users u ON u.id=e.sales_manager_id LEFT JOIN app_users ab ON ab.id=q.approved_by
       ORDER BY q.quote_date DESC, q.id DESC`);
    return { title: "Quotations", rows };
  }
  if (what === "emails") {
    const rows = await query<Row>(
      `SELECT m.sent_at::text AS "Date", m.mailbox AS "Mailbox", m.direction AS "Direction", m.from_addr AS "From", m.to_addr AS "To", m.subject AS "Subject",
              m.classification AS "Class", c.name AS "Client", e.enquiry_no AS "Enquiry", m.matched_by AS "Matched by", m.labels AS "Gmail labels",
              m.has_attachments AS "Attachments", m.needs_review AS "Needs review"
       FROM emails m LEFT JOIN clients c ON c.id=m.client_id LEFT JOIN enquiries e ON e.id=m.enquiry_id ORDER BY m.sent_at DESC NULLS LAST`);
    return { title: "Emails", rows };
  }
  // enquiries (default): the full journey, one row per enquiry
  if (sp.get("stage")) add("e.stage = $$", sp.get("stage"));
  if (sp.getAll("client").length) add("e.client_id = ANY($$::int[])", sp.getAll("client").map((x) => parseInt(x, 10)));
  if (sp.getAll("jw").length) add("e.jobwork_types ILIKE ANY($$::text[])", sp.getAll("jw").map((x) => `%${x}%`));
  if (sp.getAll("type").length) add("e.enquiry_type = ANY($$::text[])", sp.getAll("type"));
  if (sp.getAll("manager").length) add("e.sales_manager_id = ANY($$::int[])", sp.getAll("manager").map((x) => parseInt(x, 10)));
  if (sp.getAll("location").length) add("c.serviced_from = ANY($$::text[])", sp.getAll("location"));
  if (sp.getAll("market").length) add("c.market_type = ANY($$::text[])", sp.getAll("market"));
  if (sp.getAll("ctype").length) add("c.customer_type = ANY($$::text[])", sp.getAll("ctype"));
  if (sp.getAll("industry").length) add("c.industry = ANY($$::text[])", sp.getAll("industry"));
  if (sp.get("status")) add("e.status = $$", sp.get("status"));
  if (sp.get("from")) add("e.enquiry_date >= $$::date", sp.get("from"));
  if (sp.get("to")) add("e.enquiry_date <= $$::date", sp.get("to"));
  if (sp.get("q")) add("(name_match(c.name, $$) OR e.enquiry_no ILIKE $$ OR e.subject ILIKE $$)", `%${sp.get("q")}%`);
  const rows = await query<Row>(
    `SELECT c.name AS "Client", c.client_code AS "Client ID", c.customer_type AS "Customer type", c.market_type AS "Market", c.serviced_from AS "Serviced from",
            e.enquiry_no AS "Enquiry no.", e.enquiry_date::text AS "Enquiry date", e.enquiry_type AS "Enquiry type", e.jobwork_types AS "Jobwork type",
            e.subject AS "Subject", e.stage AS "Stage", e.status AS "Status", mgr.name AS "Sales manager",
            r.roll_type AS "Roll type", r.coating AS "Coating", r.qty AS "Qty", r.dia AS "Dia (mm)", r.fl AS "FL (mm)",
            q.quote_no AS "Latest quote no.", q.quote_date::text AS "Quote date", q.subtotal::float8 AS "Quote value (ex GST)", q.revision AS "Revision",
            (SELECT string_agg(po.po_no, '; ') FROM purchase_orders po WHERE po.enquiry_id=e.id) AS "PO no.",
            (SELECT sum(po.value)::float8 FROM purchase_orders po WHERE po.enquiry_id=e.id) AS "PO value",
            (SELECT string_agg(pi.pi_no, '; ') FROM proforma_invoices pi WHERE pi.enquiry_id=e.id) AS "PI no.",
            (SELECT string_agg(i.invoice_no, '; ') FROM invoices i WHERE i.enquiry_id=e.id) AS "Invoice no.",
            (SELECT sum(i.amount)::float8 FROM invoices i WHERE i.enquiry_id=e.id) AS "Invoice value",
            (SELECT sum(p.amount)::float8 FROM payments p WHERE p.enquiry_id=e.id) AS "Payment received",
            e.lost_reason AS "Lost / regret reason", e.next_followup::text AS "Next follow-up", e.remarks AS "Remarks"
     FROM enquiries e JOIN clients c ON c.id=e.client_id LEFT JOIN app_users mgr ON mgr.id=e.sales_manager_id
     LEFT JOIN LATERAL (SELECT * FROM enquiry_rolls WHERE enquiry_id=e.id ORDER BY line_no LIMIT 1) r ON true
     LEFT JOIN LATERAL (SELECT * FROM quotes WHERE enquiry_id=e.id ORDER BY revision DESC, id DESC LIMIT 1) q ON true
     ${w.length ? "WHERE " + w.join(" AND ") : ""} ORDER BY e.enquiry_date DESC NULLS LAST, e.id DESC`, p);
  return { title: "Enquiries", rows };
}

export async function GET(req: Request) {
  const url = new URL(req.url);
  const what = url.searchParams.get("what") ?? "enquiries";
  const { title, rows } = await dataset(what, url.searchParams);
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet(title);
  const cols = rows.length ? Object.keys(rows[0]) : ["(no data)"];
  ws.columns = cols.map((c) => ({ header: c, key: c, width: Math.min(40, Math.max(12, c.length + 4)) }));
  ws.addRows(rows);
  ws.getRow(1).font = { bold: true };
  ws.views = [{ state: "frozen", ySplit: 1 }];
  ws.autoFilter = { from: { row: 1, column: 1 }, to: { row: 1, column: cols.length } };
  const buf = await wb.xlsx.writeBuffer();
  const stamp = new Date().toISOString().slice(0, 10);
  return new Response(new Uint8Array(buf as ArrayBuffer), {
    headers: {
      "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "Content-Disposition": `attachment; filename="Ashoka-${title}-${stamp}.xlsx"`,
    },
  });
}
