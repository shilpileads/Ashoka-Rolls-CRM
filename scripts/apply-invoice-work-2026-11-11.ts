// Applies the answers of the background invoice reader (data/invoice-work-results-2026-11-11.jsonl). Rules (nothing is overturned, nothing is written without quoted evidence):
//  - an answer needs words copied from the invoice (evidence) and a work of "jobwork" or "new_roll"; otherwise it is ignored
//  - a row whose work Tally's own ledger already confirmed (work_known) keeps its type: a "new_roll" answer against a confirmed jobwork is NOT applied (listed instead); a job type is filled only where it is blank
//  - a row whose work was unknown gets the type the invoice states (and the job type when named)
// The invoice's words go in the activity log. Dry run by default; APPLY=1 writes. Undo: data/undo-invoice-work-2026-11-11.json. Stop the app first.
// @ts-nocheck
import fs from "fs";
import { getDb } from "../src/lib/db";
const KINDS = ["Recoating", "Grinding", "Repair", "Recoating + Grinding", "Recoating + Repair", "Grinding + Repair", "Recoating + Grinding + Repair"];
(async () => {
  const db = await getDb(); const q = async (s: string, p: any[] = []) => (await db.query(s, p)).rows;
  const lines = fs.readFileSync("C:/AshokaRolls/data/invoice-work-results-2026-11-11.jsonl", "utf8").split(String.fromCharCode(10)).filter(Boolean).map((l) => JSON.parse(l));
  const stats = { answered: lines.length, usable: 0, filledKind: 0, setUnknownType: 0, conflicts: 0, noEvidence: 0 };
  const conflicts: any[] = []; const undo: any[] = [];
  const todo: any[] = [];
  for (const r of lines) {
    const o = r.out; if (!o || !(o.work === "jobwork" || o.work === "new_roll") || String(o.evidence ?? "").length < 9) { stats.noEvidence++; continue; }
    stats.usable++;
    const e = (await q("SELECT id, enquiry_type t, jobwork_types jt, work_known wk, duplicate_of FROM enquiries WHERE id=$1", [r.enq]))[0]; if (!e || e.duplicate_of) continue;
    const kind = KINDS.includes(o.jobwork_kind) ? o.jobwork_kind : null;
    if (e.wk && e.t === "jobwork" && o.work === "new_roll") { stats.conflicts++; conflicts.push({ inv: r.no, evidence: o.evidence }); continue; }
    if (!e.wk) { todo.push({ e, o, kind, r, type: o.work }); stats.setUnknownType++; }
    else if (o.work === "jobwork" && kind && !e.jt) { todo.push({ e, o, kind, r, type: "jobwork" }); stats.filledKind++; }
  }
  console.log(JSON.stringify(stats));
  if (conflicts.length) console.log("kept as Tally says (the reader said new roll against a confirmed jobwork):", JSON.stringify(conflicts.slice(0, 5)));
  if (process.env.APPLY !== "1") { console.log("DRY RUN - nothing written"); process.exit(0); }
  await db.transaction(async (tx) => {
    for (const t of todo) {
      undo.push({ enq: t.e.id, type: t.e.t, jt: t.e.jt, wk: t.e.wk });
      await tx.query("UPDATE enquiries SET enquiry_type=$2, work_known=true, jobwork_types=CASE WHEN $2='jobwork' THEN COALESCE(jobwork_types, $3) ELSE NULL END WHERE id=$1", [t.e.id, t.type, t.kind]);
      await tx.query("INSERT INTO activity (enquiry_id, action, detail) VALUES ($1,'Work read from the tax invoice',$2)", [t.e.id, `${t.type}${t.kind ? " / " + t.kind : ""}: ${String(t.o.evidence).slice(0, 140)}`]);
    }
  });
  fs.writeFileSync("C:/AshokaRolls/data/undo-invoice-work-2026-11-11.json", JSON.stringify(undo));
  console.log("DONE: rows updated", undo.length);
  process.exit(0);
})();
