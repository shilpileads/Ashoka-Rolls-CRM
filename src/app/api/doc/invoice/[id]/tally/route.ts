import { one, query } from "@/lib/db";
import { totals } from "@/lib/docs";

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

/** A Sales voucher in Tally's import format, using the ledger names the Tally companies already use. Vishal imports it; the app never writes into Tally. */
export async function GET(_req: Request, ctx: { params: Promise<{ id: string }> }) {
  const id = parseInt((await ctx.params).id, 10);
  const v = await one<Record<string, any>>(
    `SELECT i.*, i.invoice_date::text AS d, COALESCE(c.tally_name, c.name) AS party FROM invoices i JOIN enquiries e ON e.id=i.enquiry_id JOIN clients c ON c.id=e.client_id WHERE i.id=$1`, [id]);
  if (!v) return new Response("Not found", { status: 404 });
  const lines = await query<{ qty: number; rate: number }>("SELECT qty, rate FROM invoice_lines WHERE invoice_id=$1", [id]);
  const t = totals(lines, v.other_charges ?? 0, v.gst_pct ?? 18, !!v.interstate);
  const company = v.unit_id === 2 ? "ASHOKA ROLLS LLP - GZB" : "Ashoka Rolls LLP - Ahemdabad";
  const roundLedger = v.unit_id === 2 ? "ROUNDED OFF" : "Round Off";
  const sales = `Sales (Jobwork) 998898${v.interstate ? " Interstate" : ""}`;
  const date = String(v.d).replace(/-/g, "");
  const entry = (name: string, amt: number, party = false) =>
    `<ALLLEDGERENTRIES.LIST><LEDGERNAME>${esc(name)}</LEDGERNAME><ISDEEMEDPOSITIVE>${amt < 0 ? "Yes" : "No"}</ISDEEMEDPOSITIVE>${party ? "<ISPARTYLEDGER>Yes</ISPARTYLEDGER>" : ""}<AMOUNT>${amt.toFixed(2)}</AMOUNT>${party ? `<BILLALLOCATIONS.LIST><NAME>${esc(String(v.invoice_no))}</NAME><BILLTYPE>New Ref</BILLTYPE><AMOUNT>${amt.toFixed(2)}</AMOUNT></BILLALLOCATIONS.LIST>` : ""}</ALLLEDGERENTRIES.LIST>`;
  const body = [entry(v.party, -t.grand, true), entry(sales, t.taxable), ...(v.interstate ? [entry("IGST", t.igst)] : [entry("CGST", t.cgst), entry("SGST", t.sgst)]), ...(Math.abs(t.roundOff) > 0.004 ? [entry(roundLedger, t.roundOff)] : [])].join("");
  const xml = `<ENVELOPE><HEADER><TALLYREQUEST>Import Data</TALLYREQUEST></HEADER><BODY><IMPORTDATA><REQUESTDESC><REPORTNAME>Vouchers</REPORTNAME><STATICVARIABLES><SVCURRENTCOMPANY>${esc(company)}</SVCURRENTCOMPANY></STATICVARIABLES></REQUESTDESC><REQUESTDATA><TALLYMESSAGE xmlns:UDF="TallyUDF"><VOUCHER VCHTYPE="Sales" ACTION="Create" OBJVIEW="Accounting Voucher View"><DATE>${date}</DATE><VOUCHERTYPENAME>Sales</VOUCHERTYPENAME><VOUCHERNUMBER>${esc(String(v.invoice_no))}</VOUCHERNUMBER><PARTYLEDGERNAME>${esc(v.party)}</PARTYLEDGERNAME>${v.challan_ref ? `<REFERENCE>${esc(v.challan_ref)}</REFERENCE>` : ""}<NARRATION>${esc(v.po_ref ? `PO ${v.po_ref}` : "")}</NARRATION>${body}</VOUCHER></TALLYMESSAGE></REQUESTDATA></IMPORTDATA></BODY></ENVELOPE>`;
  return new Response(xml, { headers: { "Content-Type": "application/xml", "Content-Disposition": `attachment; filename="tally-${String(v.invoice_no).replace(/[\/]/g, "-")}.xml"` } });
}
