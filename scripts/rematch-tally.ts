// Closest Tally party (from the four sheets) for every company that is not matched to Tally. Default: prints. --apply: merges strong matches, files the rest as suggestions.
import fs from "node:fs";
import { getDb } from "../src/lib/db";
import { loadParties, score, mergeClients } from "../src/lib/tally";
import { normName } from "../src/lib/ingest/billing";
(async () => {
  const db = await getDb();
  const apply = process.argv.includes("--apply");
  const parties = await loadParties();
  console.log(`${parties.length} Tally parties from the sheets`);
  const tallyClients = (await db.query<{ id: number; tally_name: string }>("SELECT id, tally_name FROM clients WHERE in_tally AND tally_match IN ('exact','auto','created') AND tally_name IS NOT NULL")).rows;
  const byName = new Map(tallyClients.map((c) => [normName(c.tally_name), c.id]));
  const cos = (await db.query<{ id: number; name: string; info: number; mk: number }>(
    `SELECT c.id, c.name, (SELECT count(*)::int FROM emails m WHERE m.client_id=c.id AND m.mailbox='info') AS info,
            (SELECT count(*)::int FROM emails m WHERE m.client_id=c.id AND COALESCE(m.mailbox,'marketing')<>'info') AS mk
     FROM clients c WHERE NOT c.hidden AND COALESCE(c.tally_match,'') NOT IN ('exact','auto','created')`)).rows;
  const out: string[] = []; const strong: { from: number; to: number; a: string; b: string }[] = []; let sug = 0;
  for (const c of cos) {
    const k = normName(c.name); let best: { p: (typeof parties)[number]; s: number; grade: string } | null = null;
    for (const p of parties) { const r = score(k, p.key); if (r.grade !== "none" && (!best || r.s > best.s)) best = { p, s: r.s, grade: r.grade }; }
    if (!best) continue;
    const tid = byName.get(best.p.key);
    out.push(`${best.grade.padEnd(8)} ${best.s.toFixed(2)}  [${c.mk}m/${c.info}i] ${c.name}  ->  ${best.p.name}${tid ? "" : "  (not in app)"}`);
    if (apply && tid && tid !== c.id) {
      if (best.grade === "strong" || best.grade === "exact") { await mergeClients(c.id, tid); strong.push({ from: c.id, to: tid, a: c.name, b: best.p.name }); }
      else { await db.query("INSERT INTO tally_suggestions (tally_client_id, candidate_client_id, score) VALUES ($1,$2,$3) ON CONFLICT (tally_client_id, candidate_client_id) DO NOTHING", [tid, c.id, best.s]); sug++; }
    }
  }
  console.log(out.sort().join("\n"));
  if (apply) { fs.writeFileSync("../data/tally-rematch-undo.json", JSON.stringify(strong)); console.log(`merged ${strong.length}, suggestions ${sug}`); }
  process.exit(0);
})();
