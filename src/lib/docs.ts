// Shared bits for the order-to-cash documents: numbering, GST, amounts in words, bank details.
import { one, query } from "./db";

export const BANK = { name: "AXIS BANK LTD", branch: "KARKARDOOMA BRANCH", address: "KARKARDOOMA, DELHI – 110092", account: "922020013377534", ifsc: "UTIB0000372", swift: "AXISINBB055", beneficiary: "Ashoka Rolls LLP" };

export const fyOf = (iso: string) => { const y = parseInt(iso.slice(0, 4), 10), m = parseInt(iso.slice(5, 7), 10); const s = m >= 4 ? y : y - 1; return { start: s, short: `${String(s).slice(2)}-${String(s + 1).slice(2)}`, long: `${s}-${String(s + 1).slice(2)}` }; };

const ones = ["", "One", "Two", "Three", "Four", "Five", "Six", "Seven", "Eight", "Nine", "Ten", "Eleven", "Twelve", "Thirteen", "Fourteen", "Fifteen", "Sixteen", "Seventeen", "Eighteen", "Nineteen"];
const tens = ["", "", "Twenty", "Thirty", "Forty", "Fifty", "Sixty", "Seventy", "Eighty", "Ninety"];
const two = (n: number) => (n < 20 ? ones[n] : `${tens[Math.floor(n / 10)]}${n % 10 ? " " + ones[n % 10] : ""}`);
const three = (n: number) => (n >= 100 ? `${ones[Math.floor(n / 100)]} Hundred${n % 100 ? " " + two(n % 100) : ""}` : two(n));
/** 1234567 -> "Twelve Lakh Thirty Four Thousand Five Hundred Sixty Seven" (Indian grouping). */
export function inWords(n: number): string {
  n = Math.round(n); if (n === 0) return "Zero";
  const parts: string[] = []; const cr = Math.floor(n / 1e7), lk = Math.floor((n % 1e7) / 1e5), th = Math.floor((n % 1e5) / 1e3), rest = n % 1e3;
  if (cr) parts.push(`${three(cr)} Crore`); if (lk) parts.push(`${two(lk)} Lakh`); if (th) parts.push(`${two(th)} Thousand`); if (rest) parts.push(three(rest));
  return parts.join(" ");
}

export interface Line { qty: number; rate: number }
/** Amounts for a bill: lines + other charges, then GST (IGST when the buyer is in another state), rounded to the rupee. */
export function totals(lines: Line[], otherCharges: number, gstPct: number, interstate: boolean) {
  const basic = lines.reduce((a, l) => a + l.qty * l.rate, 0);
  const taxable = basic + (otherCharges || 0);
  const gst = taxable * gstPct / 100;
  const cgst = interstate ? 0 : gst / 2, sgst = interstate ? 0 : gst / 2, igst = interstate ? gst : 0;
  const raw = taxable + gst; const grand = Math.round(raw);
  return { basic, taxable, cgst, sgst, igst, gst, grand, roundOff: grand - raw };
}

/** Whether a supply from this unit to this buyer is inter-state: the first two digits of a GSTIN are the state. */
export const isInterstate = (unitGst: string | null, buyerGst: string | null) => !!(unitGst && buyerGst && unitGst.slice(0, 2) !== buyerGst.slice(0, 2));

/** Next number in a series: the highest number after the last "/" among numbers that start with the same prefix, plus one. */
export async function nextNumber(table: "proforma_invoices" | "invoices", col: "pi_no" | "invoice_no", prefix: string, pad = 3): Promise<string> {
  const r = await one<{ n: number | null }>(`SELECT max((regexp_replace(${col}, '^.*[^0-9]', ''))::int) AS n FROM ${table} WHERE ${col} LIKE $1 AND regexp_replace(${col}, '^.*[^0-9]', '') ~ '^[0-9]+$'`, [`${prefix}%`]);
  return `${prefix}${String((r?.n ?? 0) + 1).padStart(pad, "0")}`;
}

/** Enquiry for a company's job work, found or made, so an invoice made from a challan always has somewhere to live. */
export async function enquiryForInvoice(clientId: number): Promise<number> {
  const ex = await one<{ id: number }>("SELECT id FROM enquiries WHERE client_id=$1 AND duplicate_of IS NULL ORDER BY (source='Tally') DESC, id DESC LIMIT 1", [clientId]);
  if (ex) return ex.id;
  const e = await one<{ id: number }>(`INSERT INTO enquiries (enquiry_no, client_id, enquiry_type, stage, status, source, no_enquiry_on_file, remarks) VALUES ($1,$2,'jobwork','invoiced','won','Jobwork',true,'Created from a dispatch challan') RETURNING id`, [`TLY/${clientId}`, clientId]);
  return e!.id;
}
export async function unitsList() { return query<{ id: number; name: string }>("SELECT id, name FROM units ORDER BY id"); }
