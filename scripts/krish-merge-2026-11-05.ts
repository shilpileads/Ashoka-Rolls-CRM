// Merges the Krishnanchal duplicates: 125 "KRISHNANCHAL PULP AND PAPER PVT LTD" and 1907 "Krishnanchal Pulp & Papers Pvt. Ltd." into 373 "KRISHNANCHAL PULP & PAPERS PRIVATE LIMITED" (the one with the 24 enquiries, 25 POs and the mail domain).
// Undo data: data/krish-merge-undo-2026-11-05.json (which rows belonged to 125 / 1907, and their client records); full backup: data/backups/pgdata-2026-11-05-before-krishnanchal-merge
// @ts-nocheck
import fs from "node:fs";
import { getDb } from "../src/lib/db";
import { mergeClients } from "../src/lib/tally";
(async () => {
  const db = await getDb(); const q = async (s, p = []) => (await db.query(s, p)).rows;
  const undo: any = { into: 373, from: {} };
  for (const id of [125, 1907]) {
    undo.from[id] = { client: (await q("SELECT * FROM clients WHERE id=$1", [id]))[0] };
    for (const t of ["enquiries", "contacts", "emails", "documents", "jobcards", "jw_dispatches", "receivables"]) undo.from[id][t] = (await q(`SELECT ${t === "emails" ? "gmail_msg_id AS id" : "id"} FROM ${t} WHERE client_id=$1`, [id])).map((r) => r.id);
    undo.from[id].aliases = (await q("SELECT alias FROM client_aliases WHERE client_id=$1", [id])).map((r) => r.alias);
  }
  fs.writeFileSync("../data/krish-merge-undo-2026-11-05.json", JSON.stringify(undo));
  for (const id of [125, 1907]) await mergeClients(id, 373);
  console.log("merged. Krishnanchal companies left:", await q("SELECT id,name FROM clients WHERE name ILIKE '%krishnanchal%'"));
  console.log("373 now:", JSON.stringify(await q("SELECT (SELECT count(*) FROM enquiries WHERE client_id=373)::int enq, (SELECT count(*) FROM jobcards WHERE client_id=373)::int jobs, (SELECT count(*) FROM emails WHERE client_id=373)::int mails, (SELECT string_agg(alias,' | ') FROM client_aliases WHERE client_id=373) aliases")));
  process.exit(0);
})();
