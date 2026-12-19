// Folds "STAR PAPER & BOARD MILL" (#284) into STAR PAPER MILLS LTD, Saharanpur (#1373): the user says there are only two Star paper companies, India and Dubai.
// Undo data: data/star-board-merge-undo-2026-11-05.json ; backup: data/backups/pgdata-2026-11-05-before-star-board-merge
// @ts-nocheck
import fs from "node:fs";
import { getDb } from "../src/lib/db";
import { mergeClients } from "../src/lib/tally";
(async () => {
  const db = await getDb(); const q = async (s, p = []) => (await db.query(s, p)).rows;
  const snap: any = { into: 1373, from: 284, client: (await q("SELECT * FROM clients WHERE id=284"))[0], aliases: (await q("SELECT alias FROM client_aliases WHERE client_id=284")).map((r) => r.alias) };
  for (const t of ["enquiries", "contacts", "documents", "jobcards", "jw_dispatches", "receivables"]) snap[t] = (await q(`SELECT id FROM ${t} WHERE client_id=284`)).map((r) => r.id);
  snap.emails = (await q("SELECT gmail_msg_id FROM emails WHERE client_id=284")).map((r) => r.gmail_msg_id);
  fs.writeFileSync("../data/star-board-merge-undo-2026-11-05.json", JSON.stringify(snap));
  await mergeClients(284, 1373);
  console.log("star paper companies now:", JSON.stringify(await q("SELECT id, name, city, state, in_tally FROM clients WHERE (name ILIKE 'star paper%' OR name ILIKE 'star paper mill%') AND NOT hidden")));
  console.log("1373 now: enquiries", (await q("SELECT count(*)::int n FROM enquiries WHERE client_id=1373"))[0].n, "| aliases:", (await q("SELECT string_agg(alias,' | ') a FROM client_aliases WHERE client_id=1373"))[0].a);
  process.exit(0);
})();
