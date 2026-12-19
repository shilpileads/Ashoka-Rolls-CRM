// Folds duplicate company records (same company, different spelling) into one record each, using the app's own mergeClients (moves enquiries, contacts, mails, documents, challans, dispatches, receivables; keeps every old spelling as an alias).
// The record kept is the Tally one when any member is in Tally (so the company stays a Client), otherwise the one with the most history.
// Left alone on purpose (need a person's decision): Ilim branches, Kaushal/Kushal units, D S vs D M Engineers, Unique Foods, PT Tengshuo, CV Berkat on-behalf-of, Kovai Maruthi (U-1), printing-machinery, Star Paper & Board Mill (#284).
// Undo data: data/company-merges-undo-2026-11-05.json ; backup: data/backups/pgdata-2026-11-05-before-company-merges
// @ts-nocheck
import fs from "node:fs";
import { getDb } from "../src/lib/db";
import { mergeClients } from "../src/lib/tally";
const GROUPS: number[][] = [
  [21, 1895], [104, 1925], [79, 362], [72, 360], [148, 1915], [602, 1373], [343, 1731], [216, 386], [244, 1334], [295, 296], [312, 403],
  [579, 1920], [326, 1930], [1433, 1903], [121, 1487], [272, 1906], [351, 1320], [122, 372], [177, 1448], [1682, 1911], [92, 367],
  [171, 1446], [243, 390], [252, 1909], [281, 395], [323, 405], [433, 1312], [331, 1355],
];
(async () => {
  const db = await getDb(); const q = async (s: string, p: unknown[] = []) => (await db.query<any>(s, p)).rows;
  const undo: any = { merges: [] }; let done = 0; const lines: string[] = [];
  for (const g of GROUPS) {
    const rows = await q(`SELECT c.id, c.name, COALESCE(c.in_tally,false) in_tally,
        (SELECT count(*) FROM enquiries e WHERE e.client_id=c.id)::int + (SELECT count(*) FROM invoices i JOIN enquiries e ON e.id=i.enquiry_id WHERE e.client_id=c.id)::int + (SELECT count(*) FROM purchase_orders p JOIN enquiries e ON e.id=p.enquiry_id WHERE e.client_id=c.id)::int h
        FROM clients c WHERE c.id = ANY($1::int[])`, [g]);
    if (rows.length < 2) continue;
    const keep = [...rows].sort((a, b) => (Number(b.in_tally) - Number(a.in_tally)) || (b.h - a.h))[0];
    for (const m of rows) {
      if (m.id === keep.id) continue;
      const snap: any = { into: keep.id, from: m.id, client: (await q("SELECT * FROM clients WHERE id=$1", [m.id]))[0], aliases: (await q("SELECT alias FROM client_aliases WHERE client_id=$1", [m.id])).map((r) => r.alias) };
      for (const t of ["enquiries", "contacts", "documents", "jobcards", "jw_dispatches", "receivables"]) snap[t] = (await q(`SELECT id FROM ${t} WHERE client_id=$1`, [m.id])).map((r) => r.id);
      snap.emails = (await q("SELECT gmail_msg_id FROM emails WHERE client_id=$1", [m.id])).map((r) => r.gmail_msg_id);
      undo.merges.push(snap);
      await mergeClients(m.id, keep.id); done++;
      lines.push(`#${m.id} ${m.name}  ->  #${keep.id} ${keep.name}`);
    }
  }
  fs.writeFileSync("../data/company-merges-undo-2026-11-05.json", JSON.stringify(undo));
  console.log("merged", done, "records:\n" + lines.join("\n"));
  console.log("companies now:", (await q("SELECT count(*)::int n FROM clients WHERE NOT hidden AND NOT COALESCE(not_a_company,false)"))[0].n);
  process.exit(0);
})();
