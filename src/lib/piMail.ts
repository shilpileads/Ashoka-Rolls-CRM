// What goes out with a proforma invoice: the mail (subject, body), the file name, and the WhatsApp message with what changed.
// "Company - Pro-Forma Invoice - number - date" (the word "Revised" is not used: the name can be changed on the mail form); a revision keeps the PI number.
import { payRows } from "./amount";
import { one, query } from "./db";
import { rateChanges } from "./rateChange";

const inr = (v: number) => Math.round(v).toLocaleString("en-IN");
const dmyDot = (iso: string) => iso.slice(0, 10).split("-").reverse().join(".");
const dmy = (iso: string) => new Date(iso.slice(0, 10) + "T00:00:00").toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric" });
const title = (d: string) => (d.split("\n")[0] ?? "").replace(/\s+/g, " ").trim();

interface PiRow { id: number; enquiry_id: number; pi_no: string | null; revision: number; d: string; company: string; amount: number; currency: string; gst_pct: number; advance_due: number | null; advance_received: number | null; adv_on: string | null; advance_by: string | null; advance_ref: string | null; revision_note: string | null; terms: string | null }
const PI_SQL = `SELECT pi.id, pi.enquiry_id, pi.pi_no, pi.revision, COALESCE(pi.pi_date, current_date)::text AS d, COALESCE(NULLIF(pi.bill_to_name,''), c.name) AS company,
                        pi.amount::float8 AS amount, pi.currency, pi.gst_pct::float8 AS gst_pct, pi.advance_due::float8 AS advance_due, pi.advance_received::float8 AS advance_received, pi.advance_date::text AS adv_on, pi.advance_by, pi.advance_ref, pi.revision_note, pi.terms
                 FROM proforma_invoices pi JOIN enquiries e ON e.id=pi.enquiry_id JOIN clients c ON c.id=e.client_id`;

export async function piRow(id: number) { return one<PiRow>(`${PI_SQL} WHERE pi.id=$1`, [id]); }
const lines = (id: number) => query<{ description: string; qty: number; rate: number }>("SELECT description, qty::float8 AS qty, rate::float8 AS rate FROM pi_lines WHERE pi_id=$1 ORDER BY line_no", [id]);

/** " (14 Dec 2026, NEFT, Ref. 123)": when and how the advance came. */
const came = (p: PiRow) => { const x = p.advance_received ? [p.adv_on ? dmy(p.adv_on) : "", p.advance_by ?? "", p.advance_ref ? `Ref. ${p.advance_ref}` : ""].filter(Boolean).join(", ") : ""; return x ? ` (${x})` : ""; };

/** "Company - Pro-Forma Invoice - M087-PI - 25.11.2026": the subject of the mail and the name of the PDF file. */
export function piTitle(p: { company: string; revision: number; pi_no: string | null; d: string }) {
  return `${p.company} - Pro-Forma Invoice - ${p.pi_no ?? ""} - ${dmyDot(p.d)}`;
}
export const piFileName = (p: { company: string; revision: number; pi_no: string | null; d: string }) =>
  piTitle(p).replace(/[\/\\:*?"<>|]+/g, "-").replace(/\s+/g, " ").trim().slice(0, 180) + ".pdf";

export async function piMail(id: number): Promise<{ subject: string; body: string } | null> {
  const p = await piRow(id); if (!p) return null;
  const ls = await lines(id);
  const exp = p.currency !== "INR";
  const body = [
    "Dear Sir,", "",
    "Please find attached our Pro-Forma Invoice for:", "",
    ...ls.map((l, i) => `${i + 1}. ${title(l.description)}${l.qty > 1 ? ` (${l.qty} nos)` : ""}: ${exp ? p.currency + " " : "Rs "}${inr(l.rate)}/- each`),
    `Grand Total${exp ? "" : " (with GST)"}: ${exp ? p.currency + " " : "Rs "}${inr(p.amount)}/-`, "",
    `P.I. No.: ${p.pi_no ?? ""}${p.revision > 0 ? ` (Revision ${p.revision})` : ""}`, `Dated: ${dmyDot(p.d)}`,
    ...(p.revision > 0 && p.revision_note ? ["", `What changed: ${p.revision_note}`] : []),
    ...["", ...payRows(p.amount, p.advance_due ?? 0, p.advance_received ?? 0).map(([label, v], i) => `${label}: ${exp ? p.currency + " " : "Rs "}${inr(v)}/-${i === 0 && p.advance_received ? came(p) : ""}`)],
    "", "Kindly arrange the payment as per the bank details on the Pro-Forma Invoice and share the payment details with us.", "",
    "Thanks & Regards,",
  ].join("\n");
  return { subject: piTitle(p), body };
}

/** The WhatsApp message to the sales manager or the MD, like the quotation one: company - Revised Pro-Forma Invoice, number and date, the PDF link, what changed. */
export async function piWaText(id: number, who: "md" | "mgr", link: string): Promise<string> {
  const cur = await piRow(id); if (!cur) return link;
  const prev = cur.revision > 0
    ? await one<PiRow>(`${PI_SQL} WHERE pi.enquiry_id=$1 AND pi.pi_no=$2 AND pi.id<>$3 AND (pi.revision, pi.id) < ($4, $3) ORDER BY pi.revision DESC, pi.id DESC LIMIT 1`, [cur.enquiry_id, cur.pi_no, cur.id, cur.revision])
    : undefined;
  const why = cur.revision_note ?? "";
  const kind = /correct|mistake|wrong|error|typo|incorrect|galat/i.test(why) ? "Corrected" : "Revised";
  const head = cur.revision > 0 ? `*${cur.company}* - ${kind} Pro-Forma Invoice (revision ${cur.revision})` : `*${cur.company}* - New Pro-Forma Invoice`;
  const out = [head, `${cur.pi_no ?? ""} · dated ${dmy(cur.d)}`, `Total: ${cur.currency === "INR" ? "₹" : cur.currency + " "}${inr(cur.amount)}${cur.currency === "INR" ? " (with GST)" : ""}`];
  const sym = cur.currency === "INR" ? "₹" : cur.currency + " ";
  payRows(cur.amount, cur.advance_due ?? 0, cur.advance_received ?? 0).forEach(([label, v], i) => out.push(`${label}: ${sym}${inr(v)}${i === 0 && cur.advance_received ? came(cur) : ""}`));
  out.push(`PDF: ${link}`);
  const nl = await lines(id);
  if (cur.revision > 0) {
    const ch: string[] = [];
    if (why.trim()) ch.push(why.trim());
    if (prev) {
      const pl = await lines(prev.id);
      const n = Math.min(pl.length, nl.length);
      for (let i = 0; i < n; i++) {
        if (pl[i].qty !== nl[i].qty) ch.push(`Line ${i + 1}: qty ${pl[i].qty} → ${nl[i].qty}`);
        for (const c of rateChanges(i + 1, pl[i], nl[i], prev.gst_pct, cur.gst_pct, cur.currency !== "INR")) ch.push(`Line ${c.line}: ${c.what} ${c.before} → ${c.now}`);
        if (title(pl[i].description) !== title(nl[i].description)) ch.push(`Line ${i + 1}: description changed`);
      }
      for (let i = n; i < nl.length; i++) ch.push(`Added: ${title(nl[i].description)} · ${nl[i].qty} no @ ₹${inr(nl[i].rate)}`);
      for (let i = n; i < pl.length; i++) ch.push(`Removed: ${title(pl[i].description)}`);
      // one line with one roller: the grand total is the same figure as the rate per roller with GST, so it is not said twice
      if (Math.round(prev.amount) !== Math.round(cur.amount) && (nl.length > 1 || nl.some((x) => x.qty > 1) || !nl.length || Math.round(pl[0]?.rate ?? 0) === Math.round(nl[0].rate))) ch.push(`Grand total ₹${inr(prev.amount)} → ₹${inr(cur.amount)}`);
      if (Math.round(prev.advance_due ?? 0) !== Math.round(cur.advance_due ?? 0)) ch.push(`Advance ₹${inr(prev.advance_due ?? 0)} → ₹${inr(cur.advance_due ?? 0)}`);
    }
    out.push("", "What changed:", ...(ch.length ? ch.map((x) => `• ${x}`) : ["• Nothing in the amounts; re-issued"]));
  } else {
    out.push("", ...nl.slice(0, 4).map((x, i) => `${i + 1}. ${title(x.description)} · ${x.qty} no @ ₹${inr(x.rate)}`));
    if (nl.length > 4) out.push(`(+${nl.length - 4} more)`);
  }
  if (who === "md") out.push("", "Please approve (reply OK).");
  else out.push("", "Please keep it ready; it goes to the client once the MD approves.");
  return out.join("\n");
}
