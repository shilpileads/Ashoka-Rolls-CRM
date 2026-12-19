// Companies marked as Tally clients only because an order matched them (tally_match='order') go back to being leads.
// Tally clients are those that came from a Tally import (exact / created). Writes an undo file first.
import { getDb } from "../src/lib/db";
import fs from "node:fs";
(async () => {
  const db = await getDb();
  const rows = (await db.query<{ id: number; name: string; tally_match: string | null; tally_name: string | null; customer_type: string | null }>(
    "SELECT id, name, tally_match, tally_name, customer_type FROM clients WHERE in_tally AND tally_match='order' ORDER BY name")).rows;
  fs.writeFileSync("../data/untally-orders-undo-2026-10-29.json", JSON.stringify(rows, null, 1));
  await db.query("UPDATE clients SET in_tally=false, tally_match=NULL WHERE in_tally AND tally_match='order'");
  const left = (await db.query<{ m: string; n: number }>("SELECT coalesce(tally_match,'(none)') m, count(*)::int n FROM clients WHERE in_tally GROUP BY 1")).rows;
  console.log(rows.length + " companies moved back to leads:");
  console.log(rows.map((r) => `${r.id} ${r.name}`).join("\n"));
  console.log("Tally clients now:", JSON.stringify(left));
  process.exit(0);
})();
