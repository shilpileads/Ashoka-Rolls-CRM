// Fills the job type (Recoating / Grinding / Repair and their combinations) of job-work enquiries that have none, from what the enquiry's OWN records say:
//  quotation lines, PI lines, the enquiry's subject, its enquiry mail, its roll details and notes, job card remarks.
// Only when those words name at least one of the three jobs. Nothing is guessed: an enquiry whose records say nothing stays blank.
// Dry run by default (prints the counts and a sample); APPLY=1 writes. Undo: data/undo-jobwork-types-2026-11-10.json (id -> old value). Stop the app first.
// @ts-nocheck
import fs from "fs";
import { getDb } from "../src/lib/db";
const COAT = /(re-?coat|re-?cover|re-?rubber|coating|rubber\s*(cover|lining)|re-?lin(e|ing)|lagging)/i;
const GRIND = /(re-?grind|grind)/i;
const REPAIR = /(repair|journal|re-?bush|weld|re-?machin|straighten|bearing seat|shaft (repair|change|replace)|re-?shaft)/i;
const label = (c: boolean, g: boolean, r: boolean) => [c && "Recoating", g && "Grinding", r && "Repair"].filter(Boolean).join(" + ");
(async () => {
  const db = await getDb();
  const rows = (await db.query(`
    SELECT e.id,
      concat_ws(' | ',
        e.subject, e.remarks, e.client_message,
        (SELECT string_agg(ql.description, ' | ') FROM quote_lines ql JOIN quotes q ON q.id=ql.quote_id WHERE q.enquiry_id=e.id AND NOT q.is_test) ,
        (SELECT string_agg(pl.description, ' | ') FROM pi_lines pl JOIN proforma_invoices p ON p.id=pl.pi_id WHERE p.enquiry_id=e.id),
        (SELECT string_agg(concat_ws(' ', r.roll_type, r.coating, r.other_spec), ' | ') FROM enquiry_rolls r WHERE r.enquiry_id=e.id),
        (SELECT string_agg(concat_ws(' ', j.remarks, j.jw_remark), ' | ') FROM jobcards j WHERE j.enquiry_id=e.id),
        (SELECT left(string_agg(left(COALESCE(m.subject,'') || ' ' || COALESCE(m.body_text,''), 1500), ' | '), 4000) FROM emails m WHERE m.enquiry_id=e.id AND m.direction='in' AND (lower(m.classification)='enquiry' OR m.ai_verdict='enquiry'))
      ) AS txt,
      (EXISTS (SELECT 1 FROM quotes q WHERE q.enquiry_id=e.id AND NOT q.is_test)) AS has_quote
    FROM enquiries e WHERE e.enquiry_type='jobwork' AND e.duplicate_of IS NULL AND COALESCE(e.jobwork_types,'')=''`)).rows;
  const todo: { id: number; to: string; has_quote: boolean }[] = [];
  for (const r of rows) {
    const t = String(r.txt ?? "");
    const c = COAT.test(t), g = GRIND.test(t), p = REPAIR.test(t);
    if (c || g || p) todo.push({ id: r.id, to: label(c, g, p), has_quote: r.has_quote });
  }
  const by: Record<string, number> = {}; for (const x of todo) by[x.to] = (by[x.to] ?? 0) + 1;
  console.log(`job-work enquiries with no job type: ${rows.length}; their own records name the job for ${todo.length}; ${rows.length - todo.length} say nothing (stay blank)`);
  console.log("by type:", JSON.stringify(by), "| of which with a quotation:", todo.filter((x) => x.has_quote).length);
  console.log("K R Pulp (1673):", JSON.stringify(todo.find((x) => x.id === 1673) ?? "not found"));
  if (process.env.APPLY !== "1") { console.log("DRY RUN - nothing written"); process.exit(0); }
  fs.writeFileSync("C:/AshokaRolls/data/undo-jobwork-types-2026-11-10.json", JSON.stringify(todo.map((x) => ({ id: x.id, old: null, to: x.to }))));
  await db.transaction(async (tx) => {
    for (const [to, n] of Object.entries(by)) { void n; await tx.query("UPDATE enquiries SET jobwork_types=$2 WHERE id = ANY($1::int[]) AND COALESCE(jobwork_types,'')=''", [todo.filter((x) => x.to === to).map((x) => x.id), to]); }
  });
  console.log("written for", todo.length, "enquiries");
  process.exit(0);
})();
