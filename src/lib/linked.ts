// The papers of one enquiry, tied together: quotation, PI, PO (job order), challan. Read in one go for any screen that wants to show them.
import { one, query } from "./db";
import { docHref } from "./files";
import type { ChallanGuess, ChallanLine } from "./challanTypes";
import type { Linked } from "./linkedTypes";

export async function linkedFor(ids: (number | null | undefined)[]): Promise<Map<number, Linked>> {
  const list = [...new Set(ids.filter((x): x is number => !!x))];
  const out = new Map<number, Linked>(list.map((id) => [id, { enquiryId: id, quote: null, pi: null, pos: [], challans: [] }]));
  if (!list.length) return out;
  const [qs, pis, pos, jcs] = await Promise.all([
    query<{ e: number; id: number; no: string; rev: number }>("SELECT enquiry_id AS e, id, quote_no AS no, revision AS rev FROM quotes WHERE enquiry_id = ANY($1::int[]) AND NOT is_test ORDER BY revision DESC, id DESC", [list]),
    query<{ e: number; id: number; no: string | null }>("SELECT enquiry_id AS e, id, pi_no AS no FROM proforma_invoices WHERE enquiry_id = ANY($1::int[]) ORDER BY pi_date DESC NULLS LAST, revision DESC, id DESC", [list]),
    query<{ e: number; id: number; no: string | null; url: string | null }>("SELECT enquiry_id AS e, id, po_no AS no, pdf_url AS url FROM purchase_orders WHERE enquiry_id = ANY($1::int[]) ORDER BY po_date DESC NULLS LAST, id DESC", [list]),
    query<{ e: number; id: number; c: number; no: string | null; url: string | null }>("SELECT enquiry_id AS e, id, client_id AS c, challan_in_no AS no, file_url AS url FROM jobcards WHERE enquiry_id = ANY($1::int[]) ORDER BY challan_in_date DESC NULLS LAST, id DESC", [list]),
  ]);
  const strip = (n: string) => n.replace(/^ARLLP\/[^/]+\/\d{4}-\d{2}\//, "").replace(/\s*\(outside app.*$/i, "");
  for (const q of qs) { const l = out.get(q.e)!; if (!l.quote) l.quote = { id: q.id, no: `${strip(q.no)}${q.rev > 0 ? ` Rev ${q.rev}` : ""}` }; }
  for (const p of pis) { const l = out.get(p.e)!; if (!l.pi) l.pi = { id: p.id, no: strip(p.no ?? "PI") }; }
  for (const p of pos) { const l = out.get(p.e)!; if (!l.pos.some((x) => x.no === (p.no ?? "no number"))) l.pos.push({ id: p.id, no: p.no ?? "no number", file: docHref(p.url) }); }
  // a record without a number is not shown beside numbered ones
  for (const l of out.values()) if (l.pos.some((p) => p.no !== "no number")) l.pos = l.pos.filter((p) => p.no !== "no number");
  for (const j of jcs) out.get(j.e)!.challans.push({ id: j.id, clientId: j.c, no: j.no ?? "no number", file: docHref(j.url) });
  return out;
}

export interface ChallanStartData { enquiry: { enquiryId: number; company: string; label: string }; prefill: Omit<Partial<ChallanGuess>, "lines"> & { lines?: Partial<ChallanLine>[] }; linked: Linked }

/** What the app already knows for a challan of this enquiry: the company, its PO number and the rollers. */
export async function challanForEnquiry(id: number): Promise<ChallanStartData | null> {
  const e = await one<{ id: number; company: string; subject: string | null; address: string | null; city: string | null; state: string | null; gst_no: string | null; kinds: string | null }>(
    "SELECT e.id, c.name AS company, e.subject, c.address, c.city, c.state, c.gst_no, e.jobwork_types AS kinds FROM enquiries e JOIN clients c ON c.id=e.client_id WHERE e.id=$1", [id]);
  if (!e) return null;
  const rolls = await query<{ roll_type: string | null; qty: number | null; dia: number | null; fl: number | null; coating: string | null; other_spec: string | null }>(
    "SELECT roll_type, qty::int AS qty, dia::float8 AS dia, fl::float8 AS fl, COALESCE(NULLIF(our_coating,''), coating) AS coating, other_spec FROM enquiry_rolls WHERE enquiry_id=$1 ORDER BY line_no", [id]);
  const linked = (await linkedFor([id])).get(id)!;
  // old imported text is tidied: a long mail subject is cut at its first bar, stray commas and line breaks leave the address
  const label = (e.subject ?? "").split("|")[0].trim();
  const address = (e.address ?? "").replace(/\s+/g, " ").replace(/(\s*,)+/g, ",").replace(/^[\s,]+|[\s,]+$/g, "");
  return {
    enquiry: { enquiryId: e.id, company: e.company, label },
    prefill: {
      company: e.company, address, city: e.city ?? "", state: e.state ?? "", gstNo: e.gst_no ?? "", poRef: linked.pos.find((p) => p.no !== "no number")?.no ?? "",
      lines: rolls.filter((r) => r.roll_type || r.dia).map((r) => ({ roller: r.roll_type ?? "", work: /grind|coat|repair/i.test(r.other_spec ?? "") ? r.other_spec! : e.kinds ?? "", qty: r.qty ?? 1, dia: r.dia, fl: r.fl, rubber: r.coating ?? "" })),
    },
    linked,
  };
}
