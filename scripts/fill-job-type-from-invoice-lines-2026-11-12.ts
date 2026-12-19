// Fills the JOB TYPE (one of the 7) of jobwork enquiries where it is blank, from the ITEM NAMES on their Tally invoices (data/tally-item-names-2026-11-12.json, read from the Tally export).
// Only a blank is ever filled; the item names copied from the invoice go in the activity log. Rules: coating / re-coating (also "ASH ... COATING") = Recoating; grinding = Grinding; repair / journal / shaft / bearing / welding = Repair; combined when more than one is named.
// Balancing, worm cutting and anything else on its own says nothing: the row is left blank. Dry run by default; APPLY=1 writes. Undo: data/undo-job-type-from-invoices-2026-11-12.json. Stop the app first.
// @ts-nocheck
import fs from "fs";
import { getDb } from "../src/lib/db";
const kindOf = (t: string): string | null => {
  const s = t.toLowerCase();
  const parts: string[] = [];
  if (/coat|reco[a]?t|re-?\s?cover|rubber\s*(cover|lining)|rubberi[sz]|re-?rubber/.test(s)) parts.push("Recoating");
  if (/grind/.test(s)) parts.push("Grinding");
  if (/repair|journal|shaft|bearing|weld/.test(s)) parts.push("Repair");
  return parts.length ? parts.join(" + ") : null;
};
(async () => {
  const db = await getDb(); const q = async (s: string, p: any[] = []) => (await db.query(s, p)).rows;
  const names = JSON.parse(fs.readFileSync("C:/AshokaRolls/data/tally-item-names-2026-11-12.json", "utf8"));
  const rows = await q(`SELECT e.id, array_agg(i.tally_guid) guids FROM enquiries e JOIN invoices i ON i.enquiry_id=e.id
    WHERE e.duplicate_of IS NULL AND e.enquiry_type='jobwork' AND COALESCE(e.jobwork_types,'')='' AND i.tally_guid IS NOT NULL GROUP BY e.id`);
  const aar = (await q(`SELECT e.id FROM enquiries e JOIN clients c ON c.id=e.client_id WHERE c.name ILIKE 'AARVEE DENIMS%' AND e.duplicate_of IS NULL`)).map((r) => r.id);
  const stat: Record<string, number> = {}; const todo: any[] = []; const unmatched: Record<string, number> = {}; let noItems = 0;
  for (const r of rows) {
    const items = [...new Set(r.guids.flatMap((g: string) => names[g]?.items ?? []))] as string[];
    if (!items.length) { noItems++; continue; }
    const k = kindOf(items.join(" | "));
    if (!k) { for (const d of items) unmatched[d.toLowerCase().slice(0, 60)] = (unmatched[d.toLowerCase().slice(0, 60)] ?? 0) + 1; continue; }
    stat[k] = (stat[k] ?? 0) + 1; todo.push({ id: r.id, k, ev: items.join(" | ").slice(0, 150) });
  }
  console.log("jobwork enquiries with a blank job type and a Tally invoice:", rows.length, "| Tally gives item names for", rows.length - noItems, "| job type can be filled:", todo.length);
  console.log("by kind:", JSON.stringify(stat));
  console.log("Aarvee Denims:", JSON.stringify(todo.filter((t) => aar.includes(t.id))));
  console.log("sample:", JSON.stringify(todo.slice(0, 5)));
  console.log("items that say nothing about the job (left blank):", JSON.stringify(Object.entries(unmatched).sort((a, b) => b[1] - a[1]).slice(0, 10)));
  console.log("no item names in Tally for", noItems, "enquiries (left blank)");
  if (process.env.APPLY !== "1") { console.log("DRY RUN - nothing written"); process.exit(0); }
  await db.transaction(async (tx) => {
    for (const t of todo) {
      await tx.query("UPDATE enquiries SET jobwork_types=$2 WHERE id=$1 AND COALESCE(jobwork_types,'')=''", [t.id, t.k]);
      await tx.query("INSERT INTO activity (enquiry_id, action, detail) VALUES ($1,'Job type read from the tax invoice',$2)", [t.id, `${t.k}: ${t.ev}`]);
    }
  });
  fs.writeFileSync("C:/AshokaRolls/data/undo-job-type-from-invoices-2026-11-12.json", JSON.stringify(todo.map((t) => ({ id: t.id }))));
  console.log("DONE: job type filled on", todo.length);
  process.exit(0);
})();
