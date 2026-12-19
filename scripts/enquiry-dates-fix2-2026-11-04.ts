// Rule as clarified: where an enquiry is recorded (client mail, or told verbally and noted) its own date stands. Only an enquiry made by us on the basis of a quotation ("no enquiry received") takes the quotation's date.
//  1. undo the 13 dates I had moved to the first quotation on enquiries that are NOT "made from the quotation"
//  2. enquiries made on the basis of a quotation: the date is the first quotation's date
// @ts-nocheck
import { getDb } from "../src/lib/db";
import fs from "node:fs";
(async () => {
  const db = await getDb();
  const q = async (s: string, p: unknown[] = []) => (await db.query<any>(s, p)).rows;
  const undo: any = { reverted: [], noenq: [] };
  await db.query("BEGIN");
  try {
    const acts = await q(`SELECT a.id, a.enquiry_id, a.detail, e.no_enquiry_on_file ne FROM activity a JOIN enquiries e ON e.id=a.enquiry_id WHERE a.action='Enquiry date set' AND a.detail ILIKE '%no enquiry mail%'`);
    for (const a of acts) {
      const m = String(a.detail).match(/^(\d{4}-\d{2}-\d{2}) -> (\d{4}-\d{2}-\d{2})/);
      if (!m || a.ne) continue; // made-from-quotation enquiries keep the quotation date
      undo.reverted.push({ id: a.enquiry_id, from: m[2], to: m[1] });
      await db.query("UPDATE enquiries SET enquiry_date=$2::date WHERE id=$1", [a.enquiry_id, m[1]]);
      await db.query("DELETE FROM activity WHERE id=$1", [a.id]);
    }
    const rows = await q(`SELECT e.id, e.enquiry_date::text d, (SELECT (min(COALESCE(x.sent_at, x.handed_at, x.quote_date::timestamptz)) AT TIME ZONE 'Asia/Kolkata')::date::text FROM quotes x WHERE x.enquiry_id=e.id AND NOT x.is_test) fq FROM enquiries e WHERE e.duplicate_of IS NULL AND e.no_enquiry_on_file`);
    for (const r of rows) {
      if (!r.fq || r.fq === r.d) continue;
      undo.noenq.push({ id: r.id, d: r.d });
      await db.query("UPDATE enquiries SET enquiry_date=$2::date WHERE id=$1", [r.id, r.fq]);
      await db.query("INSERT INTO activity (enquiry_id, action, detail) VALUES ($1,'Enquiry date set',$2)", [r.id, `${r.d} -> ${r.fq} (no enquiry received: made on the basis of the quotation, dated the day it went)`]);
    }
    await db.query("COMMIT");
    fs.writeFileSync("../data/enquiry-dates-fix2-undo-2026-11-04.json", JSON.stringify(undo));
    console.log(`reverted ${undo.reverted.length} dates; ${undo.noenq.length} 'made from the quotation' enquiries now carry the quotation date`);
  } catch (e) { await db.query("ROLLBACK"); console.log("FAILED", String(e.message)); }
  process.exit(0);
})();
