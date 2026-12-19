// Gives every enquiry a plain reference: JW-26-27/0042 (job work) or NR-26-27/0007 (new roll), numbered by date inside its financial year.
import { getDb } from "../src/lib/db";
(async () => {
  const db = await getDb();
  await db.query("ALTER TABLE enquiries ADD COLUMN IF NOT EXISTS ref text");
  const rows = (await db.query<{ id: number; t: string; d: string | null }>(
    `SELECT id, CASE WHEN enquiry_type='new_roll' THEN 'NR' ELSE 'JW' END AS t, enquiry_date::text AS d
     FROM enquiries WHERE duplicate_of IS NULL ORDER BY enquiry_date NULLS FIRST, id`)).rows;
  const seq = new Map<string, number>();
  let n = 0;
  for (const r of rows) {
    let fy = "00-00";
    if (r.d) { const y = parseInt(r.d.slice(0, 4), 10), m = parseInt(r.d.slice(5, 7), 10); const s = m >= 4 ? y : y - 1; fy = `${String(s % 100).padStart(2, "0")}-${String((s + 1) % 100).padStart(2, "0")}`; }
    const key = `${r.t}-${fy}`;
    const k = (seq.get(key) ?? 0) + 1;
    seq.set(key, k);
    await db.query("UPDATE enquiries SET ref=$2 WHERE id=$1", [r.id, `${key}/${String(k).padStart(4, "0")}`]);
    n++;
  }
  // a duplicate shows its original's reference
  await db.query("UPDATE enquiries d SET ref = o.ref FROM enquiries o WHERE d.duplicate_of = o.id");
  console.log("references assigned:", n);
  console.log([...seq.entries()].slice(-6).map(([k, v]) => `${k}: ${v}`).join("\n"));
  process.exit(0);
})();
