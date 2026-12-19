// What an uploaded PI should be linked to: the enquiry (found by the PO or challan the PI names, else by comparing the rollers), and that enquiry's quotation and PO.
import { one, query } from "./db";
import { fuzzyCompanies } from "./fuzzy";
import { challanForEnquiry } from "./linked";
import { matchPi } from "./piMatch";
import type { PiGuess, PiLink, PiLinkOptions } from "./piTypes";

export async function linkOptions(g: PiGuess): Promise<PiLinkOptions> {
  const co = g.company ? (await fuzzyCompanies(g.company, 1))[0] : undefined;
  const esc = (t: string) => t.trim().replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const named: { enquiryId: number; why: string }[] = [];
  if (co && co.score >= 0.7) {
    if (g.poRef.trim().length >= 3) {
      const hit = await query<{ enquiry_id: number; po_no: string }>(
        "SELECT o.enquiry_id, o.po_no FROM purchase_orders o JOIN enquiries e ON e.id=o.enquiry_id WHERE e.client_id=$1 AND e.duplicate_of IS NULL AND e.binned_at IS NULL AND COALESCE(o.po_no,'') ~* $2 ORDER BY o.id DESC",
        [co.id, `(^|[^0-9A-Za-z])${esc(g.poRef)}($|[^0-9A-Za-z])`]);
      for (const h of hit) named.push({ enquiryId: h.enquiry_id, why: `PO ${h.po_no} is on the PI` });
    }
    // "REF: DELIVERY NOTE-14" -> this company's challan 14 of the last few months
    if (/challan|delivery\s*(note|challan)|\brgp\b|\bd\.?c\b/i.test(g.reference)) {
      const jcs = await query<{ enquiry_id: number; challan_in_no: string }>(
        `SELECT j.enquiry_id, j.challan_in_no FROM jobcards j JOIN enquiries e ON e.id=j.enquiry_id
         WHERE j.client_id=$1 AND e.duplicate_of IS NULL AND e.binned_at IS NULL AND COALESCE(trim(j.challan_in_no),'')<>'' AND (j.challan_in_date IS NULL OR j.challan_in_date > current_date - 200) ORDER BY j.id DESC`, [co.id]);
      for (const j of jcs) if (new RegExp(`(^|[^0-9A-Za-z])${esc(j.challan_in_no)}($|[^0-9A-Za-z])`, "i").test(g.reference)) named.push({ enquiryId: j.enquiry_id, why: `Challan ${j.challan_in_no} is its reference` });
    }
  }
  const m = await matchPi(g, { include: [...new Set(named.map((n) => n.enquiryId))], docs: true });
  const options = m.matches.map((x) => {
    const n = named.find((y) => y.enquiryId === x.enquiryId);
    return { enquiryId: x.enquiryId, company: x.company, label: x.label, date: x.date, why: [n?.why, ...x.why].filter(Boolean).join("; "), otherCompany: !!x.otherCompany, quoteId: x.quoteId };
  });
  const first = named.find((n) => options.some((o) => o.enquiryId === n.enquiryId));
  options.sort((a, b) => Number(b.enquiryId === first?.enquiryId) - Number(a.enquiryId === first?.enquiryId));
  return { options, suggested: first?.enquiryId ?? m.suggest.enquiryId };
}

/** The papers of one enquiry, for the boxes on the upload page. */
export async function piLink(enquiryId: number): Promise<PiLink | null> {
  const data = await challanForEnquiry(enquiryId);
  if (!data) return null;
  const e = (await one<{ client_id: number }>("SELECT client_id FROM enquiries WHERE id=$1", [enquiryId]))!;
  const rs = (v: number | null) => (v ? ` · Rs ${Math.round(v).toLocaleString("en-IN")}` : "");
  const quotes = await query<{ id: number; quote_no: string; revision: number; subtotal: number | null }>("SELECT id, quote_no, revision, subtotal::float8 AS subtotal FROM quotes WHERE enquiry_id=$1 AND NOT is_test AND status<>'superseded' ORDER BY revision DESC, id DESC", [enquiryId]);
  const pos = await query<{ id: number; po_no: string | null; value: number | null }>("SELECT id, po_no, value::float8 AS value FROM purchase_orders WHERE enquiry_id=$1 ORDER BY po_date DESC NULLS LAST, id DESC", [enquiryId]);
  const p = data.prefill;
  return {
    enquiryId, clientId: e.client_id, company: data.enquiry.company, label: data.enquiry.label,
    quotes: quotes.map((q) => ({ id: q.id, label: `${q.quote_no.replace(/^ARLLP\/[^/]+\/\d{4}-\d{2}\//, "").replace(/\s*\(outside app.*$/i, "")}${q.revision > 0 ? ` Rev ${q.revision}` : ""}${rs(q.subtotal)}` })),
    pos: pos.map((x) => ({ id: x.id, no: x.po_no ?? "", label: `${x.po_no ?? "no number"}${rs(x.value)}` })),
    linked: data.linked, prefill: { company: p.company ?? "", address: p.address ?? "", city: p.city ?? "", state: p.state ?? "", gstNo: p.gstNo ?? "" },
  };
}
