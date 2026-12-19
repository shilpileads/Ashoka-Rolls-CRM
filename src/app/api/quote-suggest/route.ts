import { query } from "@/lib/db";
import { allQuoteVersions } from "@/lib/quoteVersions";

export const dynamic = "force-dynamic";

/** GET ?q=071 or ?q=m071 -> up to 10 quotations whose number ends with or contains what is typed (latest revision of each number). */
export async function GET(req: Request) {
  const sp = new URL(req.url).searchParams;
  // every version of every real quotation number: the search box groups them itself
  if (sp.get("all") === "1") return Response.json({ items: await allQuoteVersions() });
  const raw = (sp.get("q") ?? "").trim().slice(0, 30);
  if (!raw) return Response.json({ items: [] });
  const t = raw.toLowerCase().replace(/[^a-z0-9/_-]/g, "");
  if (!t) return Response.json({ items: [] });
  const items = await query<{ id: number; quote_no: string; revision: number; quote_date: string; subtotal: number; client: string; status: string }>(
    `SELECT * FROM (
       SELECT DISTINCT ON (q.quote_no) q.id, q.quote_no, q.revision, q.quote_date::text AS quote_date, q.subtotal::float8 AS subtotal, c.name AS client, q.status,
              (regexp_replace(lower(q.quote_no), '^.*/', '') LIKE '%' || $1) AS ends, q.quote_date AS qd
       FROM quotes q JOIN enquiries e ON e.id=q.enquiry_id JOIN clients c ON c.id=e.client_id
       WHERE NOT q.is_test AND (regexp_replace(lower(q.quote_no), '^.*/', '') LIKE '%' || $1 || '%' OR lower(q.quote_no) LIKE '%' || $1 || '%')
       ORDER BY q.quote_no, q.revision DESC, q.id DESC) x
     ORDER BY ends DESC, qd DESC LIMIT 10`, [t]);
  return Response.json({ items });
}
