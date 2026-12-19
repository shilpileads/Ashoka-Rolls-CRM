// Assigns sales managers. Every change is written to data/assign-undo-*.json first so it can be reversed.
//   P R Sinha : BILT/Ballarpur, Padmavati, Sahota, K R Pulp & Papers, N R Agarwal (all their live enquiries)
//   Manoj Gupta: VTSSA Enterprises, and every still-unassigned enquiry whose mails were forwarded (internally) to manoj.gupta@
import fs from "node:fs";
import path from "node:path";
import { getDb } from "../src/lib/db";
(async () => {
  const db = await getDb();
  const uid = async (name: string) => (await db.query<{ id: number }>("SELECT id FROM app_users WHERE name=$1", [name])).rows[0].id;
  const sinha = await uid("P R Sinha"), manoj = await uid("Manoj Gupta");
  const undo: { enquiry_id: number; was: number | null; now: number }[] = [];

  const assign = async (label: string, ids: number[], to: number, onlyUnassigned = false) => {
    if (!ids.length) { console.log(label, "-> nothing"); return; }
    const rows = (await db.query<{ id: number; sales_manager_id: number | null }>(
      `SELECT id, sales_manager_id FROM enquiries WHERE id = ANY($1::int[]) ${onlyUnassigned ? "AND sales_manager_id IS NULL" : "AND sales_manager_id IS DISTINCT FROM $2"}`,
      onlyUnassigned ? [ids] : [ids, to])).rows;
    for (const r of rows) undo.push({ enquiry_id: r.id, was: r.sales_manager_id, now: to });
    if (rows.length) {
      await db.query("UPDATE enquiries SET sales_manager_id=$2 WHERE id = ANY($1::int[])", [rows.map((r) => r.id), to]);
      await db.query("INSERT INTO activity (enquiry_id, action, detail) SELECT x, 'Assigned in bulk', $2 FROM unnest($1::int[]) AS x", [rows.map((r) => r.id), label]);
    }
    console.log(label, "->", rows.length, "enquiries changed");
  };
  const liveOf = async (clientIds: number[]) =>
    (await db.query<{ id: number }>("SELECT id FROM enquiries WHERE client_id = ANY($1::int[]) AND duplicate_of IS NULL", [clientIds])).rows.map((r) => r.id);

  const sinhaClients = (await db.query<{ id: number; name: string }>(
    `SELECT id, name FROM clients WHERE NOT hidden AND name ~* '(bilt|ballarpur|padmavati pulp|sahota papers|k r pulp|n r agarwal)'`)).rows;
  console.log("P R Sinha companies:", sinhaClients.map((c) => c.name).join(" | "));
  await assign("P R Sinha: named companies", await liveOf(sinhaClients.map((c) => c.id)), sinha);

  const vtssa = (await db.query<{ id: number }>("SELECT id FROM clients WHERE name ~* 'vtssa' AND NOT hidden")).rows.map((c) => c.id);
  await assign("Manoj Gupta: VTSSA", await liveOf(vtssa), manoj);

  // enquiries whose mails were forwarded inside the company to Manoj (not client mails he was merely copied on)
  const fwd = (await db.query<{ id: number }>(
    `SELECT DISTINCT e.id FROM emails m JOIN enquiries e ON e.id=m.enquiry_id AND e.duplicate_of IS NULL
     WHERE m.direction='internal' AND lower(coalesce(m.to_addr,'')||','||coalesce(m.cc_addr,'')) LIKE '%manoj.gupta@ashokarolls.com%'`)).rows.map((r) => r.id);
  console.log("enquiries with a mail forwarded to Manoj:", fwd.length);
  await assign("Manoj Gupta: forwarded to him (unassigned only)", fwd, manoj, true);

  fs.mkdirSync(path.resolve(process.cwd(), "..", "data"), { recursive: true });
  const f = path.resolve(process.cwd(), "..", "data", `assign-undo-${new Date().toISOString().slice(0, 10)}.json`);
  fs.writeFileSync(f, JSON.stringify(undo, null, 1));
  console.log("undo file:", f, "(" + undo.length + " changes)");
  process.exit(0);
})();
