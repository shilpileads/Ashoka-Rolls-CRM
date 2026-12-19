import { getDb } from "../src/lib/db";
(async () => {
  const db = await getDb();
  const q = async (t: string, sql: string) => { console.log("\n== " + t); console.table((await db.query(sql)).rows); };
  const LIVE = "e.duplicate_of IS NULL AND NOT c.hidden AND NOT c.not_a_company";
  await q("live enquiries", `SELECT count(*) n FROM enquiries e JOIN clients c ON c.id=e.client_id WHERE ${LIVE}`);
  await q("same ref used by more than one live enquiry",
    `SELECT count(*) AS refs, sum(n) AS records FROM (SELECT e.ref, count(*) n FROM enquiries e JOIN clients c ON c.id=e.client_id WHERE ${LIVE} AND e.ref IS NOT NULL GROUP BY e.ref HAVING count(*)>1) x`);
  await q("sample same-ref pairs",
    `SELECT e.ref, c.name, string_agg(e.id::text || ' (' || e.enquiry_date::text || ', ' || e.stage || ', ' || (SELECT count(*) FROM quotes q WHERE q.enquiry_id=e.id) || 'q)', ' | ' ORDER BY e.id) AS recs
     FROM enquiries e JOIN clients c ON c.id=e.client_id WHERE ${LIVE} AND e.ref IS NOT NULL GROUP BY e.ref, c.name HAVING count(*)>1 ORDER BY e.ref DESC LIMIT 12`);
  await q("no enquiry mail linked, but a quotation exists",
    `SELECT count(*) n FROM enquiries e JOIN clients c ON c.id=e.client_id WHERE ${LIVE}
       AND EXISTS (SELECT 1 FROM quotes q WHERE q.enquiry_id=e.id)
       AND NOT EXISTS (SELECT 1 FROM emails m WHERE m.enquiry_id=e.id AND m.direction='in' AND m.classification IN ('enquiry','followup'))`);
  await q("quote-only, by how the enquiry was created",
    `SELECT COALESCE(e.source,'?') src, count(*) n FROM enquiries e JOIN clients c ON c.id=e.client_id WHERE ${LIVE}
       AND NOT EXISTS (SELECT 1 FROM emails m WHERE m.enquiry_id=e.id AND m.direction='in' AND m.classification IN ('enquiry','followup'))
       AND EXISTS (SELECT 1 FROM quotes q WHERE q.enquiry_id=e.id) GROUP BY 1 ORDER BY 2 DESC`);
  await q("near-duplicates: same company + same work, within 21 days, different ref",
    `SELECT count(*) n FROM enquiries a JOIN enquiries b ON b.client_id=a.client_id AND b.id>a.id AND b.enquiry_type=a.enquiry_type
       AND abs(b.enquiry_date - a.enquiry_date) <= 21 AND COALESCE(b.ref,'')<>COALESCE(a.ref,'')
       JOIN clients c ON c.id=a.client_id WHERE a.duplicate_of IS NULL AND b.duplicate_of IS NULL AND NOT c.hidden`);
  await q("period shown on the dashboard screenshot guess: Oct 2026 by status",
    `SELECT c.in_tally, e.stage, count(*) FROM enquiries e JOIN clients c ON c.id=e.client_id WHERE ${LIVE} AND e.enquiry_date >= '2026-10-01' GROUP BY 1,2 ORDER BY 1,2`);
  process.exit(0);
})();
