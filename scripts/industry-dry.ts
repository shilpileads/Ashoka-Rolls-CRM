import { getDb } from "../src/lib/db";
import { guessIndustry } from "../src/lib/industry";
import fs from "node:fs";
(async () => {
  const db = await getDb();
  const rows = (await db.query<{ id: number; name: string; in_tally: boolean }>(
    "SELECT id, name, in_tally FROM clients WHERE NOT hidden AND NOT not_a_company ORDER BY name")).rows;
  const by = new Map<string, string[]>();
  const none: string[] = [];
  for (const r of rows) {
    const g = guessIndustry(r.name);
    if (!g) { none.push(`${r.id}|${r.name}`); continue; }
    by.set(g, [...(by.get(g) ?? []), `${r.id}|${r.name}`]);
  }
  let out = `TOTAL ${rows.length}\n`;
  for (const [k, v] of by) out += `\n## ${k} (${v.length})\n${v.join("\n")}\n`;
  out += `\n## UNMATCHED (${none.length})\n${none.join("\n")}\n`;
  fs.writeFileSync("../data/industry-guess.txt", out);
  console.log(`total ${rows.length}`); for (const [k, v] of by) console.log(k, v.length); console.log("unmatched", none.length);
  process.exit(0);
})();
