import { query } from "@/lib/db";

export const dynamic = "force-dynamic";

/** GET ?q=<company or enquiry number> -> up to 12 enquiries, newest first. */
export async function GET(req: Request) {
  const q = (new URL(req.url).searchParams.get("q") ?? "").trim();
  if (q.length < 2) return Response.json({ rows: [] });
  const rows = await query(
    `SELECT e.id, e.enquiry_no, c.name AS company, e.enquiry_date::text AS d, left(e.subject, 70) AS subject, e.enquiry_type AS typ
     FROM enquiries e JOIN clients c ON c.id=e.client_id
     WHERE e.duplicate_of IS NULL AND NOT c.hidden AND (name_match(c.name, $1) OR e.enquiry_no ILIKE $1) ORDER BY e.enquiry_date DESC NULLS LAST, e.id DESC LIMIT 12`, [`%${q}%`]);
  return Response.json({ rows });
}
