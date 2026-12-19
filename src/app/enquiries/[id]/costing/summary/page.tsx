import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { query } from "@/lib/db";
import { actingUser } from "@/lib/session";
import { kindOfRoll } from "@/lib/costDash/fromEnquiry";
import SummaryTable, { type SumLine } from "@/components/costdash/SummaryTable";

export const dynamic = "force-dynamic";

/** All roller lines of one enquiry on one screen: type of work, size, cost, state, and the grand total. Costing and quotation both start from here. */
export default async function CostingSummary({ params }: { params: Promise<{ id: string }> }) {
  const id = parseInt((await params).id, 10);
  if (!Number.isInteger(id)) notFound();
  const { me } = await actingUser();
  const e = (await query<{ enquiry_no: string; enquiry_type: string; client: string; subject: string | null }>(
    "SELECT e.enquiry_no, e.enquiry_type, c.name AS client, e.subject FROM enquiries e JOIN clients c ON c.id=e.client_id WHERE e.id=$1", [id]))[0];
  if (!e) notFound();
  const rows = await query<{ rid: number; line_no: number; roll_type: string | null; dia: number | null; fl: number | null; qty: number | null; work_kind: string | null;
    ckind: string | null; status: string | null; total: number | null; by: string | null }>(
    `SELECT r.id AS rid, r.line_no, r.roll_type, r.dia, r.fl, r.qty, r.work_kind, c.kind AS ckind, c.status, COALESCE(NULLIF(c.inputs->>'finalPrice','')::float8, c.total) AS total, ab.name AS by
     FROM enquiry_rolls r LEFT JOIN enquiry_costings c ON c.enquiry_id=r.enquiry_id AND c.roll_id=r.id LEFT JOIN app_users ab ON ab.id=c.approved_by
     WHERE r.enquiry_id=$1 ORDER BY r.line_no, r.id`, [id]);
  if (!rows.length) redirect(`/enquiries/${id}/costing`);
  const lines: SumLine[] = rows.map((r) => {
    const kind = kindOfRoll(r, e.enquiry_type);
    const costed = r.ckind === kind && r.status != null;          // a costing made for the other type of work does not count
    return { rid: r.rid, no: r.line_no, roller: r.roll_type ?? "", dia: r.dia, fl: r.fl, qty: r.qty && r.qty > 0 ? r.qty : 1, kind,
      status: costed ? (r.status as "draft" | "approved") : "none", total: costed ? r.total : null, by: costed ? r.by : null };
  });
  return (
    <div className="mx-auto max-w-[1100px]">
      <div className="mb-1 text-[13px] text-stone-600"><Link href={`/enquiries/${id}`} className="underline">← Enquiry</Link></div>
      <h1 className="mb-3 text-xl font-bold">Costing summary: {e.client}</h1>
      <SummaryTable enquiryId={id} lines={lines} canApprove={me?.role === "admin"} />
    </div>
  );
}
