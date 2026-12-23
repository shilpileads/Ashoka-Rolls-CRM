// The open enquiries (one row per roller line) that can be costed, newest first: used by the "Generate costing" list and by the enquiry picker on the costing dashboard.
import { query } from "@/lib/db";

export interface PickRow {
  id: number; enquiry_no: string; d: string | null; client: string; subject: string | null; stage: string;
  rid: number | null; line_no: number | null; roll_type: string | null; dia: number | null; fl: number | null; cstatus: string | null; total: number | null;
}

export async function pickRows(type: "new_roll" | "job_work", q = ""): Promise<PickRow[]> {
  return query<PickRow>(
    `SELECT e.id, e.enquiry_no, e.enquiry_date::text AS d, c.name AS client, left(e.subject, 70) AS subject, e.stage, r.id AS rid, r.line_no, r.roll_type, r.dia, r.fl, k.status AS cstatus, COALESCE(NULLIF(k.inputs->>'finalPrice','')::float8, k.total) AS total
     FROM enquiries e JOIN clients c ON c.id=e.client_id
     LEFT JOIN enquiry_rolls r ON r.enquiry_id=e.id
     LEFT JOIN enquiry_costings k ON k.enquiry_id=e.id AND COALESCE(k.roll_id,0)=COALESCE(r.id,0)
     WHERE e.duplicate_of IS NULL AND e.status='open' AND NOT COALESCE(e.dormant,false) AND e.source NOT IN ('Tally','Invoice (Credflow)')
       AND ${type === "new_roll" ? "e.enquiry_type='new_roll'" : "e.enquiry_type<>'new_roll'"} ${q ? "AND (name_match(c.name, $1) OR e.enquiry_no ILIKE $1 OR e.subject ILIKE $1)" : ""}
     ORDER BY e.enquiry_date DESC NULLS LAST, e.id DESC, r.line_no, r.id LIMIT 80`, q ? [`%${q}%`] : []);
}
