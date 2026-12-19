// The same PI number can belong to two companies (numbers are typed outside the app). Each stays its own PI; the screens say who else has the number.
import { query } from "./db";
import type { SameNo } from "./piTypes";

/** For a query over `proforma_invoices p` joined to `enquiries e`: the other companies whose PI has this number. */
export const SAME_NO_SQL = `(SELECT string_agg(DISTINCT c2.name, ', ') FROM proforma_invoices p2 JOIN enquiries e2 ON e2.id=p2.enquiry_id JOIN clients c2 ON c2.id=e2.client_id
  WHERE p.pi_no ~ '[0-9]' AND lower(trim(p2.pi_no))=lower(trim(p.pi_no)) AND e2.client_id<>e.client_id AND e2.duplicate_of IS NULL AND e2.binned_at IS NULL)`;

/** Every company that has a PI with this number, its latest version. A "number" with no digit in it ("DATE", "ORDER") is not a number. */
export async function sameNumber(no: string): Promise<SameNo[]> {
  const n = no.trim();
  if (!/\d/.test(n)) return [];
  return query<SameNo>(
    `SELECT DISTINCT ON (e.client_id) p.id, c.name AS company, e.client_id AS "clientId", e.id AS "enquiryId", p.revision, COALESCE(p.pi_date::text,'') AS date, p.amount::float8 AS amount
     FROM proforma_invoices p JOIN enquiries e ON e.id=p.enquiry_id JOIN clients c ON c.id=e.client_id
     WHERE lower(trim(p.pi_no))=lower($1) AND e.duplicate_of IS NULL AND e.binned_at IS NULL
     ORDER BY e.client_id, p.revision DESC, p.id DESC`, [n]);
}
