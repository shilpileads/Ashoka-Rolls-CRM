import { query } from "@/lib/db";
import { describeLine } from "@/lib/poParse";
import { docHref } from "@/lib/files";
import type { CandDoc, CandLine, Candidate } from "@/lib/poCandidate";

export const dynamic = "force-dynamic";

const sizeOf = (d: string) => { const m = /(?:dia(?:meter)?\.?\s*[-:]?\s*)?(\d{2,4}(?:\.\d+)?)\s*(?:mm)?\s*[xX*×]\s*(\d{3,5}(?:\.\d+)?)/i.exec(d); return m ? { dia: +m[1], fl: +m[2] } : { dia: null, fl: null }; };
type L = { doc: number; description: string | null; qty: number | null; rate: number | null; roll_type: string | null; dia: number | null; fl: number | null };
const line = (l: L): CandLine => {
  const text = l.description ?? "", d = describeLine(text), s = sizeOf(text);
  return { roller: (l.roll_type ?? "").trim() || d.roller || text.slice(0, 60), work: d.work, dia: l.dia ?? s.dia, fl: l.fl ?? s.fl, qty: l.qty ?? 1, rate: l.rate && l.rate > 0 ? l.rate : null };
};

/** GET ?ids=1,2,3 -> for each enquiry its journey (quotations and revisions, PIs, challan, PO) with the rate of every roller, so an uploaded PO can be matched exactly. Read only. */
export async function GET(req: Request) {
  const ids = [...new Set((new URL(req.url).searchParams.get("ids") ?? "").split(",").map((x) => parseInt(x, 10)).filter((x) => x > 0))].slice(0, 12);
  if (!ids.length) return Response.json({ rows: [] });
  const [enq, rolls, quotes, ql, pis, pl, pos, chs] = await Promise.all([
    query<{ id: number; company: string; d: string | null; typ: string | null; kind: string | null; subject: string | null; ref: string | null }>(
      "SELECT e.id, c.name AS company, e.enquiry_date::text AS d, e.enquiry_type AS typ, e.jobwork_types AS kind, e.subject, e.client_ref AS ref FROM enquiries e JOIN clients c ON c.id=e.client_id WHERE e.id = ANY($1::int[])", [ids]),
    query<L>("SELECT enquiry_id AS doc, COALESCE(other_spec,'') AS description, qty::float8 AS qty, NULL::float8 AS rate, roll_type, dia::float8 AS dia, fl::float8 AS fl FROM enquiry_rolls WHERE enquiry_id = ANY($1::int[]) ORDER BY line_no, id", [ids]),
    query<{ id: number; eid: number; quote_no: string; revision: number; d: string | null; status: string; sent: string | null; subtotal: number | null }>(
      "SELECT id, enquiry_id AS eid, quote_no, revision, quote_date::text AS d, status, sent_at::text AS sent, subtotal::float8 AS subtotal FROM quotes WHERE enquiry_id = ANY($1::int[]) AND NOT is_test ORDER BY enquiry_id, quote_no, revision, id", [ids]),
    query<L>("SELECT l.quote_id AS doc, l.description, l.qty::float8 AS qty, l.unit_price::float8 AS rate, r.roll_type, r.dia::float8 AS dia, r.fl::float8 AS fl FROM quote_lines l JOIN quotes q ON q.id=l.quote_id LEFT JOIN enquiry_rolls r ON r.id=l.roll_id WHERE q.enquiry_id = ANY($1::int[]) AND NOT q.is_test AND (l.qty > 0 OR l.unit_price > 0) ORDER BY l.quote_id, l.line_no", [ids]),
    query<{ id: number; eid: number; pi_no: string | null; revision: number; d: string | null; sent: string | null; amount: number | null; pdf: string | null }>(
      "SELECT id, enquiry_id AS eid, pi_no, revision, pi_date::text AS d, sent_on::text AS sent, amount::float8 AS amount, pdf_url AS pdf FROM proforma_invoices WHERE enquiry_id = ANY($1::int[]) ORDER BY enquiry_id, pi_date NULLS FIRST, revision, id", [ids]),
    query<L>("SELECT l.pi_id AS doc, l.description, l.qty::float8 AS qty, l.rate::float8 AS rate, NULL::text AS roll_type, NULL::float8 AS dia, NULL::float8 AS fl FROM pi_lines l JOIN proforma_invoices p ON p.id=l.pi_id WHERE p.enquiry_id = ANY($1::int[]) ORDER BY l.pi_id, l.line_no", [ids]),
    query<{ eid: number; no: string | null; d: string | null; pdf: string | null }>("SELECT enquiry_id AS eid, po_no AS no, po_date::text AS d, pdf_url AS pdf FROM purchase_orders WHERE enquiry_id = ANY($1::int[]) ORDER BY po_date NULLS FIRST, id", [ids]),
    query<{ eid: number; no: string | null; d: string | null; file: string | null }>("SELECT enquiry_id AS eid, challan_in_no AS no, COALESCE(challan_in_date, received_on)::text AS d, file_url AS file FROM jobcards WHERE enquiry_id = ANY($1::int[]) ORDER BY challan_in_date NULLS FIRST, id", [ids]),
  ]);
  const rows: Candidate[] = ids.map((id) => enq.find((e) => e.id === id)).filter((e) => !!e).map((e) => {
    const docs: CandDoc[] = [
      ...quotes.filter((q) => q.eid === e.id).map((q) => ({
        key: `q${q.id}`, kind: "quote" as const, no: q.quote_no.split("/").pop() ?? q.quote_no, rev: q.revision, date: q.d, sent: !!q.sent || q.status === "sent",
        total: q.subtotal, href: `/quotes/${q.id}/pdf`, lines: ql.filter((l) => l.doc === q.id).map(line),
      })),
      ...pis.filter((p) => p.eid === e.id).map((p) => ({
        key: `p${p.id}`, kind: "pi" as const, no: (p.pi_no ?? "").split("/").pop() ?? "", rev: p.revision, date: p.d, sent: !!p.sent,
        total: p.amount, href: docHref(p.pdf) ?? `/pi/${p.id}`,
        // a PI line has only words: the roller's name is the enquiry roller of the same size
        lines: pl.filter((l) => l.doc === p.id).map(line).map((x) => { const r = rolls.find((y) => y.doc === e.id && y.roll_type && y.dia != null && y.fl != null && x.dia != null && x.fl != null && Math.abs(y.dia - x.dia) <= 1 && Math.abs(y.fl - x.fl) <= 1); return r ? { ...x, roller: (r.roll_type ?? "").trim() } : x; }),
      })),
    ];
    return {
      id: e.id, company: e.company, date: e.d, work: e.typ === "new_roll" ? "New roll" : e.kind || "Job work", subject: e.subject, ref: e.ref,
      rolls: rolls.filter((r) => r.doc === e.id).map((r) => ({ ...line({ ...r, description: "" }), roller: (r.roll_type ?? "").trim() || "Roller" })),
      docs,
      pos: pos.filter((p) => p.eid === e.id).map((p) => ({ no: p.no, date: p.d, href: docHref(p.pdf) })),
      challans: chs.filter((c) => c.eid === e.id).map((c) => ({ no: c.no, date: c.d, href: docHref(c.file) })),
    };
  });
  return Response.json({ rows });
}
