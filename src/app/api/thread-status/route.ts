import { NextResponse } from "next/server";
import { query } from "@/lib/db";

export const dynamic = "force-dynamic";

const STAGE: Record<string, string> = { enquiry: "Enquiry", quoted: "Quotation sent", revised: "Revised quotation", po: "PO received", pi: "PI raised", invoiced: "Invoiced", paid: "Paid" };

/** What the app has done for an open Gmail conversation, found by its subject: the enquiry(ies) it is linked to, where each stands in the journey, and the links to open the row.
 *  Called by the Gmail add-on (gmail-extension). Read only. */
export async function GET(req: Request) {
  const u = new URL(req.url);
  const subj = (u.searchParams.get("s") ?? "").trim().replace(/^(\s*(re|fwd?|fw|aw)\s*:\s*)+/i, "").replace(/\s+/g, " ").slice(0, 160);
  const h = { "access-control-allow-origin": "*", "cache-control": "no-store" };
  if (subj.length < 4) return NextResponse.json({ linked: false, items: [] }, { headers: h });
  const rows = await query<{ id: number; cid: number; client: string; in_tally: boolean; d: string | null; stage: string | null; status: string | null; mgr: string | null; mails: number; last: string }>(
    `SELECT e.id, e.client_id AS cid, c.name AS client, c.in_tally, e.enquiry_date::text AS d, e.stage, e.status, u.name AS mgr, count(m.*)::int AS mails, max(m.sent_at)::text AS last
     FROM emails m JOIN enquiries e ON e.id=m.enquiry_id AND e.duplicate_of IS NULL JOIN clients c ON c.id=e.client_id LEFT JOIN app_users u ON u.id=e.sales_manager_id
     WHERE lower(regexp_replace(m.subject, '^(\\s*(re|fwd?|fw|aw)\\s*:\\s*)+', '', 'i')) LIKE lower($1) || '%'
     GROUP BY e.id, c.name, c.in_tally, e.stage, e.status, u.name ORDER BY max(m.sent_at) DESC LIMIT 4`, [subj.slice(0, 70)]);
  const items = [];
  for (const r of rows) {
    const [quotes, pos, pis, invs, pays, acts] = await Promise.all([
      query<{ no: string }>("SELECT quote_no AS no FROM quotes WHERE enquiry_id=$1 AND NOT is_test ORDER BY id", [r.id]),
      query<{ no: string | null }>("SELECT po_no AS no FROM purchase_orders WHERE enquiry_id=$1 ORDER BY id", [r.id]),
      query<{ no: string | null }>("SELECT pi_no AS no FROM proforma_invoices WHERE enquiry_id=$1 ORDER BY id", [r.id]),
      query<{ no: string | null }>("SELECT invoice_no AS no FROM invoices WHERE enquiry_id=$1 ORDER BY id", [r.id]),
      query<{ n: number }>("SELECT count(*)::int AS n FROM payments WHERE enquiry_id=$1", [r.id]),
      query<{ at: string; action: string }>("SELECT at::text AS at, action FROM activity WHERE enquiry_id=$1 ORDER BY at DESC LIMIT 3", [r.id]),
    ]);
    const short = (n: string) => { const p = n.split("/"); const last = p.pop() ?? ""; return /^\d{2}-\d{2}$/.test(last) && p.length ? p.pop()! : last; };
    items.push({
      id: r.id, company: r.client, client: r.in_tally, date: r.d, stage: r.status === "lost" ? "Lost" : STAGE[r.stage ?? ""] ?? r.stage, manager: r.mgr, mails: r.mails,
      journey: [
        { step: "Enquiry", done: true },
        { step: "Quotation", done: quotes.length > 0, detail: quotes.map((q) => short(q.no)).join(", ") },
        { step: "PO", done: pos.length > 0, detail: pos.map((p) => p.no ?? "").filter(Boolean).join(", ") },
        { step: "PI", done: pis.length > 0, detail: pis.map((p) => p.no ?? "").filter(Boolean).join(", ") },
        { step: "Invoice", done: invs.length > 0, detail: invs.map((p) => p.no ?? "").filter(Boolean).slice(0, 3).join(", ") },
        { step: "Payment", done: (pays[0]?.n ?? 0) > 0 },
      ],
      recent: acts.map((a) => ({ at: a.at, what: a.action })),
      rowUrl: `${u.origin}/?client=${r.cid}&eq=${r.id}&period=all&tally=all&m=all&t=1`, enquiryUrl: `${u.origin}/enquiries/${r.id}`,
    });
  }
  return NextResponse.json({ linked: items.length > 0, items }, { headers: h });
}
