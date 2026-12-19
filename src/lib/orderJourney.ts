// The journey of each enquiry in a PI or PO folder row: its enquiry, quotation, PO, PI, challan and invoice, read for a whole page of rows in a few queries.
import { query } from "./db";
import { linkedFor } from "./linked";
import type { Journey } from "@/components/desk/OrderTable";

export async function orderJourneyFor(enquiryIds: number[]): Promise<Map<number, Journey>> {
  const ids = [...new Set(enquiryIds)];
  const out = new Map<number, Journey>();
  if (!ids.length) return out;
  const [linked, enqs, invs] = await Promise.all([
    linkedFor(ids),
    query<{ id: number; d: string | null; work: string; rollers: string | null }>(
      `SELECT e.id, e.enquiry_date::text AS d, CASE WHEN e.enquiry_type='new_roll' THEN 'New roll' ELSE COALESCE(NULLIF(e.jobwork_types,''),'Job work') END AS work,
              (SELECT string_agg(DISTINCT COALESCE(NULLIF(r.roll_type,''),'Roller') || CASE WHEN r.dia IS NOT NULL AND r.fl IS NOT NULL THEN ' ' || (round(r.dia)::int)::text || 'x' || (round(r.fl)::int)::text ELSE '' END, ', ') FROM enquiry_rolls r WHERE r.enquiry_id=e.id AND (COALESCE(r.roll_type,'')<>'' OR r.dia IS NOT NULL)) AS rollers
       FROM enquiries e WHERE e.id = ANY($1::int[])`, [ids]),
    query<{ e: number; no: string | null }>("SELECT enquiry_id AS e, invoice_no AS no FROM invoices WHERE enquiry_id = ANY($1::int[]) ORDER BY invoice_date DESC NULLS LAST, id DESC", [ids]),
  ]);
  const inv = new Map<number, string>();
  for (const i of invs) if (i.no && !inv.has(i.e)) inv.set(i.e, i.no);
  for (const e of enqs) {
    const l = linked.get(e.id);
    const po = l?.pos.find((p) => p.no !== "no number") ?? l?.pos[0] ?? null;
    const ch = l?.challans[0] ?? null;
    out.set(e.id, {
      enquiry: { id: e.id, label: e.rollers ?? e.work, date: e.d },
      quote: l?.quote ?? null, po: po ? { id: po.id, no: po.no } : null, pi: l?.pi ?? null,
      challan: ch ? { no: ch.no, href: `/jobwork/${ch.clientId}?show=all&open=${ch.id}` } : null, invoice: inv.get(e.id) ?? null,
    });
  }
  return out;
}
