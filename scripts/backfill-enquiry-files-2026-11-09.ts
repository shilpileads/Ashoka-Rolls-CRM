// Attaches to each enquiry the drawings / enquiry files / other real files (PDF, Word, Excel, CAD, big photos or scans) that came on mails ALREADY filed on it, where the file is not on the enquiry yet.
// Mails whose link to the enquiry was only a guess are left out. Default = dry run (prints counts, changes nothing). Run with APPLY=1 to write. Undo: data/undo-backfill-files-2026-11-09.json (ids of the added documents). Stop the app first.
// @ts-nocheck
import fs from "fs";
import { getDb } from "../src/lib/db";
const SEL = `
  SELECT m.enquiry_id, a.email_key, a.filename, a.kind, a.size, a.saved_path, m.matched_by
  FROM email_attachments a JOIN emails m ON m.gmail_msg_id = a.email_key
  JOIN enquiries e ON e.id = m.enquiry_id
  WHERE m.enquiry_id IS NOT NULL AND a.saved_path IS NOT NULL AND e.duplicate_of IS NULL
    AND COALESCE(m.matched_by,'') NOT ILIKE '%latest_enquiry%' AND COALESCE(m.matched_by,'') NOT ILIKE 'client_name%'
    AND ( a.kind IN ('drawing','enquiry')
          OR (a.kind = 'other' AND (a.filename ~* '\\.(pdf|dwg|dxf|docx?|xlsx?)$'
               OR (a.filename ~* '\\.(jpe?g|png|tiff?)$' AND COALESCE(a.size,0) >= 40000 AND a.filename !~* '^(image\\d+|outlook|~)' AND a.filename !~* '(logo|signature|banner|footer|facebook|linkedin|twitter|instagram|youtube)'))) )
    AND NOT EXISTS (SELECT 1 FROM documents d WHERE d.enquiry_id = m.enquiry_id AND (d.name = a.filename OR d.url = 'file:///' || replace(a.saved_path, '\\', '/')))`;
(async () => {
  const db = await getDb();
  const only = (process.env.ONLY_ENQ ?? "").split(",").filter(Boolean).map(Number); // ONLY_ENQ=6272 limits it to those enquiries
  const rows = (await db.query(SEL)).rows.filter((r) => !only.length || only.includes(r.enquiry_id));
  // the same file can sit on several mails of one enquiry: keep one
  const seen = new Set<string>(); const todo = [];
  for (const r of rows) { const k = r.enquiry_id + "|" + r.filename; if (!seen.has(k)) { seen.add(k); todo.push(r); } }
  const byEnq = new Set(todo.map((r) => r.enquiry_id));
  const byKind: Record<string, number> = {}; for (const r of todo) byKind[r.kind] = (byKind[r.kind] ?? 0) + 1;
  console.log(`files to attach: ${todo.length} on ${byEnq.size} enquiries`, JSON.stringify(byKind));
  const ext: Record<string, number> = {}; for (const r of todo) { const x = (r.filename.match(/\.[a-z0-9]+$/i)?.[0] ?? "?").toLowerCase(); ext[x] = (ext[x] ?? 0) + 1; }
  console.log("by type:", JSON.stringify(ext));
  const mine = todo.filter((r) => [6271, 6272].includes(r.enquiry_id));
  console.log("the two being reviewed:", JSON.stringify(mine.map((r) => [r.enquiry_id, r.filename])));
  console.log("sample:", JSON.stringify(todo.slice(0, 8).map((r) => [r.enquiry_id, r.filename, r.kind])));
  if (process.env.APPLY !== "1") { console.log("DRY RUN - nothing written"); process.exit(0); }
  const added: number[] = [];
  for (const r of todo) {
    const ins = await db.query(`INSERT INTO documents (enquiry_id, client_id, kind, name, url, gmail_msg_id) VALUES ($1,(SELECT client_id FROM enquiries WHERE id=$1),$2,$3,$4,$5) RETURNING id`,
      [r.enquiry_id, r.kind, r.filename, "file:///" + r.saved_path.replace(/\\/g, "/"), r.email_key]);
    added.push(ins.rows[0].id);
  }
  fs.writeFileSync("C:/AshokaRolls/data/undo-backfill-files-2026-11-09" + (only.length ? "-" + only.join("_") : "") + ".json", JSON.stringify(added));
  console.log("added", added.length, "documents");
  process.exit(0);
})();
