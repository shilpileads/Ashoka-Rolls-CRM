import { query } from "./db";

export interface JStep { key: string; label: string; state: "app" | "mail" | "none"; date: string | null; note?: string }

/**
 * The journey of each enquiry, step by step, with where each step was seen: in the app's records ("app"), only in the mails ("mail"), or not at all ("none").
 * Enquiry > Quoted > Revised > PO > Advance > PI > Invoice > Paid.
 */
export async function journeyFor(ids: number[]): Promise<Map<number, JStep[]>> {
  const out = new Map<number, JStep[]>();
  if (!ids.length) return out;
  const [enq, qs, ml, po, pi, inv, pay, jc] = await Promise.all([
    query<{ id: number; d: string | null }>("SELECT id, enquiry_date::text AS d FROM enquiries WHERE id = ANY($1::int[])", [ids]),
    query<{ enquiry_id: number; d: string | null; rv: number; sent: boolean; handed: string | null }>(
      "SELECT enquiry_id, min(quote_date)::text AS d, max(revision)::int AS rv, bool_or(sent_at IS NOT NULL) AS sent, min(handed_at)::date::text AS handed FROM quotes WHERE enquiry_id = ANY($1::int[]) AND NOT is_test GROUP BY 1", [ids]),
    query<{ enquiry_id: number; classification: string; direction: string; d: string }>(
      "SELECT enquiry_id, classification, direction, min(sent_at)::date::text AS d FROM emails WHERE enquiry_id = ANY($1::int[]) AND classification IN ('quotation','revised_quotation','revision_request','po','pi','invoice','payment') GROUP BY 1,2,3", [ids]),
    query<{ enquiry_id: number; d: string | null }>("SELECT enquiry_id, min(po_date)::text AS d FROM purchase_orders WHERE enquiry_id = ANY($1::int[]) GROUP BY 1", [ids]),
    query<{ enquiry_id: number; d: string | null; adv: number; sent: string | null }>("SELECT enquiry_id, min(pi_date)::text AS d, COALESCE(sum(advance_received),0)::float8 AS adv, min(sent_on)::text AS sent FROM proforma_invoices WHERE enquiry_id = ANY($1::int[]) GROUP BY 1", [ids]),
    query<{ enquiry_id: number; d: string | null }>("SELECT enquiry_id, min(invoice_date)::text AS d FROM invoices WHERE enquiry_id = ANY($1::int[]) GROUP BY 1", [ids]),
    query<{ enquiry_id: number; d: string | null }>("SELECT y.enquiry_id, min(y.paid_on)::text AS d FROM payments y WHERE y.enquiry_id = ANY($1::int[]) GROUP BY 1 HAVING (bool_or(COALESCE(y.mode,'') <> 'Advance') OR sum(y.amount) >= COALESCE((SELECT max(z.amount) FROM proforma_invoices z WHERE z.enquiry_id=y.enquiry_id),0) - 1)", [ids]),
    query<{ enquiry_id: number; d: string | null }>("SELECT enquiry_id, min(challan_in_date)::text AS d FROM jobcards WHERE enquiry_id = ANY($1::int[]) GROUP BY 1", [ids]),
  ]);
  const by = <T extends { enquiry_id: number }>(rows: T[]) => new Map(rows.map((r) => [r.enquiry_id, r]));
  const Q = by(qs), P = by(po), PI = by(pi), I = by(inv), PAY = by(pay), JC = by(jc);
  const mail = (id: number, cls: string[], dir?: string) => ml.filter((m) => m.enquiry_id === id && cls.includes(m.classification) && (!dir || m.direction === dir)).map((m) => m.d).sort()[0] ?? null;
  for (const e of enq) {
    const id = e.id, q = Q.get(id), p = P.get(id), pi1 = PI.get(id), i = I.get(id), pa = PAY.get(id);
    const step = (key: string, label: string, app: string | null | false, mailD: string | null, note?: string): JStep =>
      app !== false && app !== null && app !== undefined ? { key, label, state: "app", date: app || null, note } : mailD ? { key, label, state: "mail", date: mailD, note: "from the mails" } : { key, label, state: "none", date: null };
    out.set(id, [
      { key: "enq", label: "Enquiry", state: "app", date: e.d },
      step("quote", "Quoted", q ? (q.d ?? "") : null, mail(id, ["quotation"], "out"), q ? (q.sent ? "sent to client" : q.handed ? "with manager" : "in the app") : undefined),
      step("rev", "Revised", q && q.rv > 0 ? (q.d ?? "") : null, mail(id, ["revised_quotation", "revision_request"])),
      step("po", JC.get(id) && !p ? "Challan" : "PO", p ? (p.d ?? "") : JC.get(id) ? (JC.get(id)!.d ?? "") : null, mail(id, ["po"], "in")),
      step("adv", "Advance", pi1 && pi1.adv > 0 ? (pi1.d ?? "") : null, mail(id, ["payment"], "in")),
      step("pi", "PI", pi1 ? (pi1.d ?? "") : null, mail(id, ["pi"])),
      step("pisent", "PI sent", pi1 && pi1.sent ? pi1.sent : null, mail(id, ["pi"], "out")),
      step("inv", "Invoice", i ? (i.d ?? "") : null, mail(id, ["invoice"], "out")),
      step("paid", "Paid", pa ? (pa.d ?? "") : null, null),
    ]);
  }
  return out;
}
