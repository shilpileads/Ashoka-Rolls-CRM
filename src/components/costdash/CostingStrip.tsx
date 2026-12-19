import Link from "next/link";
import { query } from "@/lib/db";
import { fmt } from "@/lib/costDash/format";
import QuoteByChat from "./QuoteByChat";

/** On the enquiry page: the costing step of the journey. Generate costing, then See costing, then (once the MD approves) Make quotation. One button per roller line. */
export default async function CostingStrip({ enquiryId }: { enquiryId: number }) {
  const rows = await query<{ rid: number | null; line_no: number | null; roll_type: string | null; dia: number | null; fl: number | null; status: string | null; total: number | null; by: string | null }>(
    `SELECT r.id AS rid, r.line_no, r.roll_type, r.dia, r.fl,
            CASE WHEN c.status='draft' AND c.inputs->>'line' IS NULL AND c.inputs->>'dia' IS NULL AND c.inputs->>'fl' IS NULL THEN NULL ELSE c.status END AS status, COALESCE(NULLIF(c.inputs->>'finalPrice','')::float8, c.total) AS total, ab.name AS by
     FROM enquiry_rolls r LEFT JOIN enquiry_costings c ON c.enquiry_id=r.enquiry_id AND c.roll_id=r.id LEFT JOIN app_users ab ON ab.id=c.approved_by
     WHERE r.enquiry_id=$1 ORDER BY r.line_no, r.id`, [enquiryId]).catch(() => []);
  const loose = rows.length ? [] : await query<{ status: string; total: number | null; by: string | null }>(
    "SELECT c.status, c.total, ab.name AS by FROM enquiry_costings c LEFT JOIN app_users ab ON ab.id=c.approved_by WHERE c.enquiry_id=$1 AND c.roll_id IS NULL", [enquiryId]).catch(() => []);
  const items = rows.length ? rows : [{ rid: null, line_no: null, roll_type: null, dia: null, fl: null, status: loose[0]?.status ?? null, total: loose[0]?.total ?? null, by: loose[0]?.by ?? null }];
  const btn = "rounded-md border px-3 py-1 text-[12.5px] font-semibold";
  return (
    <div className="mb-4 flex flex-wrap items-center gap-2 rounded-lg border-2 border-black bg-sky-50 px-3 py-2 text-[13px] text-black">
      <b>Costing</b>
      <span className="text-stone-700">Generate costing, then make the quotation. Or skip the costing.</span>
      <span className="flex-1" />
      {items.map((x, k) => {
        const href = `/enquiries/${enquiryId}/costing${x.rid ? `?roll=${x.rid}` : ""}`;
        const label = items.length > 1 ? `Line ${x.line_no ?? k + 1}${x.roll_type ? ` (${x.roll_type})` : ""}: ` : "";
        return x.status == null
          ? <Link key={k} href={href} className={`${btn} border-black bg-black text-white`}>{label}Generate costing</Link>
          : x.status === "approved"
            ? <Link key={k} href={href} className={`${btn} border-emerald-700 bg-emerald-100 text-emerald-900`}>{label}Costing approved ✓{x.total != null ? ` · Rs ${fmt(Math.round(x.total))}` : ""}</Link>
            : <Link key={k} href={href} className={`${btn} border-amber-600 bg-amber-100 text-amber-950`}>{label}See costing{x.total != null ? ` · Rs ${fmt(Math.round(x.total))}` : " · total NA"}</Link>;
      })}
      {items.length > 1 ? <Link href={`/enquiries/${enquiryId}/costing/summary`} className={`${btn} border-black bg-white text-black`}>All lines · summary</Link> : null}
      <Link href={`/enquiries/${enquiryId}/quote`} className={`${btn} border-black bg-black text-white`}>Make quotation</Link>
      <QuoteByChat enquiryId={enquiryId} className={`${btn} border-red-600 bg-white text-red-700 hover:bg-red-50`} />
    </div>
  );
}
