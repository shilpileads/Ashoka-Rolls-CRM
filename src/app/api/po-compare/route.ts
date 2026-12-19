import { one, query } from "@/lib/db";
import { describeLine } from "@/lib/poParse";

export const dynamic = "force-dynamic";

interface DocLine { description: string; qty: number; rate: number; dia: number | null; fl: number | null; roller: string; work: string }
const sizeOf = (d: string) => { const m = /(?:dia(?:meter)?\.?\s*[-:]?\s*)?(\d{2,4}(?:\.\d+)?)\s*(?:mm)?\s*[xX*×]\s*(\d{3,5}(?:\.\d+)?)/i.exec(d); return m ? { dia: +m[1], fl: +m[2] } : { dia: null, fl: null }; };

/**
 * GET ?enquiry=ID -> the latest quotation and the latest proforma invoice of that enquiry with their lines (quantity, rate, size),
 * so an uploaded PO can be shown beside them: what we quoted, what the PI says, what the customer ordered.
 */
export async function GET(req: Request) {
  const eid = parseInt(new URL(req.url).searchParams.get("enquiry") ?? "", 10);
  if (!Number.isFinite(eid)) return Response.json({ quote: null, pi: null });
  const q = await one<{ id: number; quote_no: string; revision: number; subtotal: number; gst_pct: number | null; status: string; payment_terms: string | null; delivery: string | null }>(
    "SELECT id, quote_no, revision, subtotal::float8 AS subtotal, gst_pct::float8 AS gst_pct, status, payment_terms, delivery FROM quotes WHERE enquiry_id=$1 AND NOT is_test AND status<>'superseded' ORDER BY revision DESC, id DESC LIMIT 1", [eid]);
  const ql = q ? await query<{ description: string; qty: number; rate: number; dia: number | null; fl: number | null }>(
    "SELECT l.description, l.qty::float8 AS qty, l.unit_price::float8 AS rate, r.dia::float8 AS dia, r.fl::float8 AS fl FROM quote_lines l LEFT JOIN enquiry_rolls r ON r.id=l.roll_id WHERE l.quote_id=$1 AND (l.qty > 0 OR l.unit_price > 0) ORDER BY l.line_no", [q.id]) : [];
  const p = await one<{ id: number; pi_no: string | null; revision: number; amount: number | null; gst_pct: number | null; currency: string | null; terms: string | null }>(
    "SELECT id, pi_no, revision, amount::float8 AS amount, gst_pct::float8 AS gst_pct, currency, terms FROM proforma_invoices WHERE enquiry_id=$1 ORDER BY pi_date DESC NULLS LAST, revision DESC, id DESC LIMIT 1", [eid]);
  const pl = p ? await query<{ description: string; qty: number; rate: number }>("SELECT description, qty::float8 AS qty, rate::float8 AS rate FROM pi_lines WHERE pi_id=$1 ORDER BY line_no", [p.id]) : [];
  const fix = (l: { description: string; qty: number; rate: number; dia?: number | null; fl?: number | null }): DocLine => { const s = sizeOf(l.description); const d = describeLine(l.description); return { description: l.description, qty: l.qty, rate: l.rate, dia: l.dia ?? s.dia, fl: l.fl ?? s.fl, roller: d.roller, work: d.work }; };
  return Response.json({
    quote: q ? { label: `Quotation ${q.quote_no.split("/").pop()}${q.revision > 0 ? ` Rev ${q.revision}` : ""}`, subtotal: q.subtotal, gstPct: q.gst_pct ?? 18, paymentTerms: q.payment_terms ?? "", delivery: q.delivery ?? "", lines: ql.map(fix) } : null,
    pi: p ? { label: `PI ${(p.pi_no ?? "").split("/").pop()}${p.revision > 0 ? ` Rev ${p.revision}` : ""}`, amount: p.amount, gstPct: p.gst_pct ?? 18, terms: p.terms ?? "", lines: pl.map(fix) } : null,
  });
}
