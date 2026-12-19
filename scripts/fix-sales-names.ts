// Fixes company names that were read wrongly from sales@ mail, merges the repeats, hides the freight forwarder. Writes an undo list.
import fs from "node:fs";
import { getDb } from "../src/lib/db";
import { mergeClients } from "../src/lib/tally";
(async () => {
  const db = await getDb(); const log: unknown[] = [];
  const rename = async (id: number, name: string) => { const o = (await db.query<{ name: string }>("SELECT name FROM clients WHERE id=$1", [id])).rows[0]; if (!o) return; await db.query("UPDATE clients SET name=$2 WHERE id=$1", [id, name]); log.push({ id, from: o.name, to: name }); };
  await rename(1082, "Akhilesh Jain (company to confirm)");
  await rename(1152, "Khalsa Engg Works"); await mergeClients(1201, 1152); log.push({ merged: 1201, into: 1152 });
  await rename(1210, "Miraj Multicolour Pvt Ltd");
  await rename(1208, "Dev Kiran Paper Mills (P) Ltd");
  await rename(1189, "MEPCO");
  await rename(1197, "Editora Tele-3");
  await rename(1196, "Straps India");
  await rename(1213, "Al Rimal Paper, Board & Requirements Trading Co.");
  await rename(1204, "Nalaka Exercise Book Industries (Pvt) Ltd");
  const saw = (await db.query<{ id: number }>("SELECT id FROM clients WHERE name ILIKE 'MOHAMMED SALEH MAHMOUD SAWWAN' AND NOT hidden LIMIT 1")).rows[0];
  if (saw) { await mergeClients(1078, saw.id); log.push({ merged: 1078, into: saw.id }); }
  const mergeEnq = async (keep: number, drop: number) => {
    for (const t of ["quotes", "purchase_orders", "proforma_invoices", "invoices", "payments", "documents", "emails", "activity"]) await db.query(`UPDATE ${t} SET enquiry_id=$1 WHERE enquiry_id=$2`, [keep, drop]);
    await db.query("UPDATE enquiries SET duplicate_of=$1 WHERE id=$2", [keep, drop]); log.push({ enquiryMerged: drop, into: keep });
  };
  for (const d of [3206, 3207, 3211]) await mergeEnq(3205, d);
  await mergeEnq(3219, 3221);
  const nip = await db.query("UPDATE clients SET hidden=true, manual_hidden=true WHERE id=1217 RETURNING name"); log.push({ hidden: nip.rows });
  fs.writeFileSync("../data/sales-names-undo.json", JSON.stringify(log));
  console.log(JSON.stringify(log));
  process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });
