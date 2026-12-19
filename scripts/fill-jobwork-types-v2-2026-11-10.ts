// Job type (Recoating / Grinding / Repair and combinations) of job-work enquiries, read from what the enquiry's OWN records describe:
//  quotation / PI line items, the PO documents' text, the client's enquiry mail and its attachments' text, the enquiry's subject / notes / roll details, job card remarks.
// Order-level boilerplate ("Scope of Services: ...", general terms) is IGNORED: only work described on the items counts. An enquiry whose records name no job stays blank.
// Applies to: enquiries with NO job type, and the ones the first pass set (data/undo-jobwork-types-2026-11-10.json) if the stricter reading says something else.
// Dry run by default; APPLY=1 writes. Undo: data/undo-jobwork-types-v3-2026-11-10.json (id -> old value). Stop the app first.
// @ts-nocheck
import fs from "fs";
import { getDb } from "../src/lib/db";
const COAT = /(re-?coat|re-?cover|re-?rubber|coating|rubber\s*(cover|lining)|re-?lin(e|ing)|lagging)/i;
const GRIND = /(re-?grind|grind)/i;
const REPAIR = /(repair|journal|re-?bush|weld|re-?machin|straighten|bearing seat|shaft (repair|change|replace)|re-?shaft)/i;
const label = (c: boolean, g: boolean, r: boolean) => [c && "Recoating", g && "Grinding", r && "Repair"].filter(Boolean).join(" + ");
// text that describes the whole order, not an item: left out
const clean = (t: string) => t
  .replace(/[•·▪●]\s*(re-?)?grind\w*/gi, " ") // a bare "• Grinding" bullet may only be a step of the coating process, not a separate service
  .replace(/scope of services\s*:?[^\n]{0,240}/gi, " ")
  .replace(/specific terms of (the )?contract[\s\S]{0,700}/gi, " ")
  .replace(/annexure[\s-]*s?[\s\S]{0,6000}/gi, " ")
  .replace(/general terms[\s\S]{0,4000}/gi, " ");
(async () => {
  const db = await getDb();
  const firstPass: Record<number, string> = {};
  try { for (const x of JSON.parse(fs.readFileSync("C:/AshokaRolls/data/undo-jobwork-types-2026-11-10.json", "utf8"))) firstPass[x.id] = x.to; } catch { /* none */ }
  const rows = (await db.query(`
    SELECT e.id, e.jobwork_types cur,
      concat_ws(' | ',
        e.subject, e.remarks, e.client_message,
        (SELECT string_agg(ql.description, ' | ') FROM quote_lines ql JOIN quotes q ON q.id=ql.quote_id WHERE q.enquiry_id=e.id AND NOT q.is_test),
        (SELECT string_agg(pl.description, ' | ') FROM pi_lines pl JOIN proforma_invoices p ON p.id=pl.pi_id WHERE p.enquiry_id=e.id),
        (SELECT string_agg(concat_ws(' ', r.roll_type, r.coating, r.other_spec), ' | ') FROM enquiry_rolls r WHERE r.enquiry_id=e.id),
        (SELECT string_agg(concat_ws(' ', j.remarks, j.jw_remark), ' | ') FROM jobcards j WHERE j.enquiry_id=e.id),
        (SELECT left(string_agg(left(COALESCE(m.subject,'') || ' ' || COALESCE(m.body_text,''), 1500), ' | '), 4000) FROM emails m WHERE m.enquiry_id=e.id AND m.direction='in' AND (lower(m.classification)='enquiry' OR m.ai_verdict='enquiry')),
        (SELECT left(string_agg(left(COALESCE(a.text_content,''), 6000), ' | '), 24000) FROM email_attachments a
           WHERE a.saved_path IN (SELECT pdf_url FROM purchase_orders WHERE enquiry_id=e.id UNION SELECT pdf_url FROM proforma_invoices WHERE enquiry_id=e.id UNION SELECT pdf_url FROM invoices WHERE enquiry_id=e.id UNION SELECT pdf_url FROM quotes WHERE enquiry_id=e.id AND NOT is_test)),
        (SELECT left(string_agg(left(COALESCE(a.text_content,''), 5000), ' | '), 20000) FROM email_attachments a JOIN emails m ON m.gmail_msg_id=a.email_key
           WHERE m.enquiry_id=e.id AND m.direction='in' AND lower(m.classification) IN ('enquiry','po') AND a.saved_path IS NOT NULL AND a.filename ~* '[.](pdf|docx?|xlsx?)$' AND COALESCE(a.size,0) > 3000)
      ) AS txt
    FROM enquiries e WHERE e.enquiry_type='jobwork' AND e.duplicate_of IS NULL`)).rows;
  const todo: { id: number; old: string | null; to: string; why: string }[] = [];
  let untouchedSet = 0, still = 0;
  for (const r of rows) {
    const t = clean(String(r.txt ?? ""));
    const c = COAT.test(t), g = GRIND.test(t), p = REPAIR.test(t);
    const to = c || g || p ? label(c, g, p) : "";
    const blank = !r.cur;
    const mine = !blank && firstPass[r.id] === r.cur; // set by the first pass (not by the person)
    if (blank && to) todo.push({ id: r.id, old: null, to, why: "new" });
    else if (blank) still++;
    else if (mine && to && to !== r.cur) { todo.push({ id: r.id, old: r.cur, to, why: "corrected" }); if (process.env.SHOW === "1") { const m = t.match(/.{0,70}(grind).{0,70}/i); console.log("CORR", r.id, r.cur, "->", to, "|", m ? m[0].replace(/\s+/g, " ") : "(no grind)"); } }
    else if (mine && !to) todo.push({ id: r.id, old: r.cur, to: "", why: "cleared" });
    else if (mine) untouchedSet++;
  }
  const by: Record<string, number> = {}; for (const x of todo) { const k = x.why + ": " + (x.to || "(blank)"); by[k] = (by[k] ?? 0) + 1; }
  console.log(`job-work enquiries: ${rows.length} (now also reading the PO / PI / invoice / quotation FILES). still blank after reading everything (records name no job): ${still}`);
  console.log("changes:", JSON.stringify(by));
  console.log(`first-pass values confirmed unchanged: ${untouchedSet}; K R Pulp 1673:`, JSON.stringify(todo.find((x) => x.id === 1673) ?? "unchanged"));
  if (process.env.APPLY !== "1") { console.log("DRY RUN - nothing written"); process.exit(0); }
  fs.writeFileSync("C:/AshokaRolls/data/undo-jobwork-types-v3-2026-11-10.json", JSON.stringify(todo));
  await db.transaction(async (tx) => {
    for (const x of todo) await tx.query("UPDATE enquiries SET jobwork_types=$2 WHERE id=$1", [x.id, x.to || null]);
  });
  console.log("written for", todo.length, "enquiries");
  process.exit(0);
})();
