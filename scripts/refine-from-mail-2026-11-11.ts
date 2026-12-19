// Re-reads the given enquiries (IDS=6337,6338) with the stronger reader (the enquiry mail AND its drawings read together) and corrects them:
//  - new roll / jobwork type, the job type
//  - the rolls: weak ones (no size and no spec, e.g. a bare "Single Roll") are replaced by what the mail and drawings state
// Undo: data/undo-refine-<ids>-2026-11-11.json (old type, job type and rolls). Stop the app first.
// @ts-nocheck
import fs from "fs";
// the app's settings (the AI key) are in .env.local; the app loads them itself, a script has to
for (const l of fs.readFileSync("C:/AshokaRolls/app/.env.local", "utf8").split(String.fromCharCode(10))) { const m = l.trim().match(/^([A-Z0-9_]+)=(.*)$/); if (m && !process.env[m[1]]) process.env[m[1]] = m[2].replace(/^"|"$/g, ""); }
import { getDb, query } from "../src/lib/db";
import { readEnquiryWithAI, aiToForm } from "../src/lib/aiEnquiryRead";
import { insertRollsFromForm } from "../src/lib/rollRead";
(async () => {
  const ids = (process.env.IDS ?? "").split(",").map(Number).filter(Boolean);
  const db = await getDb();
  const undo: any[] = [];
  for (const id of ids) {
    const e = (await db.query("SELECT id, enquiry_type, jobwork_types FROM enquiries WHERE id=$1", [id])).rows[0];
    const hex = (await db.query("SELECT thread_hex FROM emails WHERE enquiry_id=$1 AND direction='in' AND (lower(classification)='enquiry' OR ai_verdict='enquiry') AND thread_hex IS NOT NULL ORDER BY sent_at LIMIT 1", [id])).rows[0]?.thread_hex;
    if (!e || !hex) { console.log(id, "no enquiry mail"); continue; }
    const ai = await readEnquiryWithAI(hex);
    console.log(id, "read:", JSON.stringify(ai));
    if (!ai) continue;
    const old = (await db.query("SELECT * FROM enquiry_rolls WHERE enquiry_id=$1", [id])).rows;
    undo.push({ id, type: e.enquiry_type, jobwork_types: e.jobwork_types, rolls: old });
    const weak = old.filter((r) => r.dia == null && r.fl == null && !r.other_spec && !r.drawing_no);
    if (ai.rolls.length && weak.length === old.length) { // only when nothing the person or a better read put there would be lost
      await db.query("DELETE FROM enquiry_rolls WHERE enquiry_id=$1", [id]);
      const fd = new FormData(); aiToForm(fd, ai);
      await insertRollsFromForm(id, fd, ai.work ?? e.enquiry_type, ai.kind ?? "");
    }
    if (ai.work && ai.work !== e.enquiry_type) await db.query("UPDATE enquiries SET enquiry_type=$2, jobwork_types=$3 WHERE id=$1", [id, ai.work, ai.work === "jobwork" ? (ai.kind ?? e.jobwork_types) : null]);
    else if (ai.kind && !e.jobwork_types) await db.query("UPDATE enquiries SET jobwork_types=$2 WHERE id=$1", [id, ai.kind]);
    await db.query("INSERT INTO activity (enquiry_id, action, detail) VALUES ($1,'Re-read from the mail and drawings',$2)", [id, `${ai.work ?? "?"}${ai.kind ? " / " + ai.kind : ""}; ${ai.rolls.length} roll(s)`]);
  }
  fs.writeFileSync(`C:/AshokaRolls/data/undo-refine-${ids.join("_")}-2026-11-11.json`, JSON.stringify(undo));
  for (const id of ids) console.log(id, JSON.stringify((await db.query("SELECT e.enquiry_type, e.jobwork_types, (SELECT json_agg(json_build_object('type', r.roll_type, 'qty', r.qty, 'dia', r.dia, 'fl', r.fl, 'oal', r.oal, 'drg', r.drawing_no, 'spec', r.other_spec)) FROM enquiry_rolls r WHERE r.enquiry_id=e.id) rolls FROM enquiries e WHERE e.id=$1", [id])).rows[0]));
  process.exit(0);
})();
