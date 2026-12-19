// "Enquiry date" for every enquiry that has a quotation. We quote within a day or two, so:
//   - the client's enquiry mail is linked and falls in the 10 days up to the first quotation -> the enquiry date is that mail's date;
//   - no mail at all (told verbally / to the manager) and the stored date is more than 2 days from the first quotation (or after it) -> the enquiry date is the first quotation's date;
//   - a mail exists but outside that window -> left alone (nothing forced).
// Usage: npx tsx scripts/enquiry-dates-sync.ts [--apply]   (undo: data/enquiry-dates-undo-2026-11-04.json)
// @ts-nocheck
import { getDb } from "../src/lib/db";
import fs from "node:fs";
(async () => {
  const apply = process.argv.includes("--apply");
  const db = await getDb();
  const q = async (s: string, p: unknown[] = []) => (await db.query<any>(s, p)).rows;
  const rows = await q(`
    SELECT e.id, e.enquiry_date::text d, left(c.name,34) cname,
           (SELECT min(COALESCE(x.sent_at, x.handed_at, x.quote_date::timestamptz)) FROM quotes x WHERE x.enquiry_id=e.id AND NOT x.is_test) fq,
           (SELECT min(m.sent_at) FROM emails m WHERE m.enquiry_id=e.id AND m.direction='in') fin
    FROM enquiries e JOIN clients c ON c.id=e.client_id
    WHERE e.duplicate_of IS NULL AND EXISTS (SELECT 1 FROM quotes x WHERE x.enquiry_id=e.id AND NOT x.is_test)`);
  const DAY = 86400000, IST = 5.5 * 3600 * 1000, iso = (v: any) => new Date(new Date(v).getTime() + IST).toISOString().slice(0, 10), dnum = (d: string) => Date.parse(d + "T00:00:00Z") / DAY;
  const changes: any[] = [];
  let fromMail = 0, fromQuote = 0, kept = 0;
  for (const r of rows) {
    const qd = iso(r.fq);
    if (r.fin) {
      const md = iso(r.fin), gap = dnum(qd) - dnum(md);
      if (gap >= 0 && gap <= 10) { if (md !== r.d) { changes.push({ ...r, nd: md, why: "mail" }); fromMail++; } } else kept++;
    } else {
      const gap = dnum(qd) - dnum(r.d);
      if (gap > 2 || gap < 0) { changes.push({ ...r, nd: qd, why: "quotation" }); fromQuote++; }
    }
  }
  const byYear: any = {}; changes.forEach((c) => { const y = c.nd.slice(0, 4); byYear[y] = (byYear[y] || 0) + 1; });
  console.log(`enquiries with a quotation: ${rows.length} | dates to set from the enquiry mail: ${fromMail} | from the first quotation (no mail): ${fromQuote} | left alone (mail more than 10 days before the quotation): ${kept}`);
  console.log("new dates by year:", JSON.stringify(byYear));
  changes.slice(0, 5).forEach((c) => console.log(" -", c.cname, c.d, "->", c.nd, "(" + c.why + ")"));
  if (!apply) { console.log("(read-only: nothing changed)"); process.exit(0); }
  const undo: any = [];
  await db.query("BEGIN");
  try {
    for (const c of changes) {
      undo.push({ id: c.id, d: c.d });
      await db.query("UPDATE enquiries SET enquiry_date=$2::date WHERE id=$1", [c.id, c.nd]);
      await db.query("INSERT INTO activity (enquiry_id, action, detail) VALUES ($1,'Enquiry date set',$2)", [c.id, `${c.d} -> ${c.nd} (${c.why === "mail" ? "date of the client's enquiry mail" : "no enquiry mail: the day the first quotation went"})`]);
    }
    await db.query("COMMIT");
    fs.writeFileSync("../data/enquiry-dates-undo-2026-11-04.json", JSON.stringify(undo));
    console.log("applied:", changes.length);
  } catch (e) { await db.query("ROLLBACK"); console.log("FAILED", String(e.message)); }
  process.exit(0);
})();
