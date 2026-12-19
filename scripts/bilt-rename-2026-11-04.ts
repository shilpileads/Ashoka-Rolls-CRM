// BILT Graphic Paper Products and Ballarpur Industries are one company. Its POs are addressed to "Ballarpur Industries LTD, Unit Shree Gopal Paper Mill Compound, Yamuna Nagar-135001".
// Company name -> "Ballarpur Industries Ltd" (the old names stay as aliases, so mails and typed names still find it). Every existing quotation keeps the name it was made under.
// @ts-nocheck
import { getDb } from "../src/lib/db";
import fs from "node:fs";
(async () => {
  const db = await getDb();
  const q = async (s: string, p: unknown[] = []) => (await db.query<any>(s, p)).rows;
  const c = (await q("SELECT id, name FROM clients WHERE id=475"))[0];
  if (!c) { console.log("client 475 not found"); process.exit(1); }
  const NEW = "Ballarpur Industries Ltd";
  if (c.name === NEW) { console.log("already renamed"); process.exit(0); }
  const undo: any = { client: c, aliasesAdded: [], quotesSnapshotted: [] };
  await db.query("BEGIN");
  try {
    // 1. quotations made so far keep the name they were printed with
    const snap = await q("UPDATE quotes SET bill_to_name=$2 WHERE bill_to_name IS NULL AND enquiry_id IN (SELECT id FROM enquiries WHERE client_id=$1) RETURNING id", [c.id, c.name]);
    undo.quotesSnapshotted = snap.map((r: any) => r.id);
    // 2. the company is called Ballarpur from now on; the old names still find it
    for (const a of [c.name, "BILT Graphic Paper Products Ltd", "BILT Graphic Paper Products Limited", "BILT", "Ballarpur Industries Limited", "Ballarpur Industries LTD"]) {
      const r = await q("INSERT INTO client_aliases (client_id, alias) VALUES ($1,$2) ON CONFLICT DO NOTHING RETURNING id", [c.id, a]);
      if (r.length) undo.aliasesAdded.push(r[0].id);
    }
    await db.query("UPDATE clients SET name=$2 WHERE id=$1", [c.id, NEW]);
    await db.query("COMMIT");
    fs.writeFileSync("../data/bilt-rename-undo-2026-11-04.json", JSON.stringify(undo));
    console.log("renamed:", c.name, "->", NEW, "| quotations keeping the old name:", undo.quotesSnapshotted.length, "| aliases:", undo.aliasesAdded.length);
  } catch (e) { await db.query("ROLLBACK"); console.log("FAILED", String(e.message)); }
  process.exit(0);
})();
