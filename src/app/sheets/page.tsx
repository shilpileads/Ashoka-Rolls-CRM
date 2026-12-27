import { query } from "@/lib/db";
import { PageHead } from "@/components/ui";
import SheetsView, { type SheetRow } from "./SheetsView";

export const dynamic = "force-dynamic";

/** Costing sheets: the folder Mohit used to keep in Excel. One row per costing sheet, any company, any device. */
export default async function Sheets() {
  const rows = await query<SheetRow>(
    `SELECT ec.id, ec.enquiry_id AS enq, ec.roll_id AS roll, ec.kind, ec.total::float8 AS total, ec.created_at::date::text AS d, c.name AS company,
            er.roll_type AS roller, er.dia::float8 AS dia, er.fl::float8 AS fl, er.coating AS coating,
            q.id AS qid, q.quote_no AS qno, q.revision AS qrev,
            CASE WHEN q.id IS NOT NULL AND (q.sent_at IS NOT NULL OR q.status IN ('sent','accepted')) THEN 'client'
                 WHEN ec.status = 'approved' OR q.id IS NOT NULL THEN 'manager'
                 ELSE 'pending' END AS status
       FROM enquiry_costings ec
       JOIN enquiries e ON e.id = ec.enquiry_id
       JOIN clients c ON c.id = e.client_id
       LEFT JOIN enquiry_rolls er ON er.id = ec.roll_id
       LEFT JOIN LATERAL (SELECT x.id, x.quote_no, x.revision, x.sent_at, x.status FROM quotes x WHERE x.enquiry_id = ec.enquiry_id AND NOT x.is_test AND x.status <> 'superseded' ORDER BY (x.sent_at IS NOT NULL) DESC, x.revision DESC, x.id DESC LIMIT 1) q ON true
      WHERE e.duplicate_of IS NULL
      ORDER BY ec.created_at DESC, ec.id DESC`);
  return (
    <>
      <PageHead title="Costing sheets" sub="Type a company name to see all its costing sheets. Tap one to open it with the working, the enquiry and the drawings." />
      <SheetsView rows={rows} />
    </>
  );
}
