import { getDb } from "../src/lib/db";
(async () => {
  const db = await getDb();
  const r = await db.query(
    `SELECT c.name, a.id a_id, b.id b_id, a.enquiry_date::text a_date, b.enquiry_date::text b_date,
            ra.roll_type, ra.dia::float8 dia, ra.fl::float8 fl, ra.qty a_qty, rb.qty b_qty,
            (SELECT count(*) FROM quotes q WHERE q.enquiry_id=a.id) a_q, (SELECT count(*) FROM quotes q WHERE q.enquiry_id=b.id) b_q,
            a.stage a_stage, b.stage b_stage, a.client_ref a_ref, b.client_ref b_ref
     FROM enquiries a JOIN enquiries b ON b.client_id=a.client_id AND b.id>a.id AND b.enquiry_type=a.enquiry_type AND abs(b.enquiry_date-a.enquiry_date)<=60
     JOIN clients c ON c.id=a.client_id
     JOIN enquiry_rolls ra ON ra.enquiry_id=a.id JOIN enquiry_rolls rb ON rb.enquiry_id=b.id
          AND lower(COALESCE(rb.roll_type,''))=lower(COALESCE(ra.roll_type,'')) AND rb.dia IS NOT DISTINCT FROM ra.dia AND rb.fl IS NOT DISTINCT FROM ra.fl
     WHERE a.duplicate_of IS NULL AND b.duplicate_of IS NULL AND NOT c.hidden AND (ra.dia IS NOT NULL OR ra.roll_type IS NOT NULL)
       AND a.enquiry_date >= '2025-04-01'
     ORDER BY a.enquiry_date DESC LIMIT 60`);
  console.log("strong candidates (same company, same work, same roll + size, within 60 days, since Apr 2025):", r.rows.length);
  console.table(r.rows.map((x: any) => ({ co: String(x.name).slice(0, 28), a: x.a_id, b: x.b_id, ad: x.a_date, bd: x.b_date, roll: String(x.roll_type ?? "").slice(0, 22), dia: x.dia, fl: x.fl, qa: x.a_qty, qb: x.b_qty, aq: x.a_q, bq: x.b_q, as: x.a_stage, bs: x.b_stage })));
  process.exit(0);
})();
