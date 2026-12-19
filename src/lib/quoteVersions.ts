// Every real quotation version in the app, for searching by number.
import { query } from "./db";
import type { QuoteVersion } from "./quoteNumber";

export type QuoteRowFull = QuoteVersion;

export const allQuoteVersions = () => query<QuoteRowFull>(
  `SELECT q.id, q.enquiry_id, e.client_id, c.name AS client, q.quote_no, q.revision, q.quote_date::text AS quote_date, q.subtotal::float8 AS subtotal, q.status, q.revision_reason AS why, q.mfg, e.enquiry_type AS typ, e.jobwork_types AS jw,
     (SELECT json_agg(json_build_object('d', l.description, 'qty', l.qty, 'rate', l.unit_price) ORDER BY l.line_no) FROM quote_lines l WHERE l.quote_id=q.id AND (l.unit_price > 0 OR l.qty > 0)) AS lines,
     CASE WHEN q.pdf_url ~* '^https?://' THEN q.pdf_url END AS web
   FROM quotes q JOIN enquiries e ON e.id=q.enquiry_id JOIN clients c ON c.id=e.client_id
   WHERE NOT q.is_test AND e.duplicate_of IS NULL AND e.binned_at IS NULL AND NOT c.hidden AND q.quote_no !~* '^(MAIL/|UNNUMBERED)'
   ORDER BY q.quote_date DESC NULLS LAST, q.id DESC`);
