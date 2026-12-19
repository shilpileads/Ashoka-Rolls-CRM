// Applies the safe PO -> quotation links from data/po-quote-links-proposal-2026-11-05.json: confidence high or medium, and the quotation is on the PO's own enquiry (nothing is moved, only the link is set).
// Undo: data/po-quote-links-undo-2026-11-05.json (set quote_id back to NULL on those PO ids). Backup: data/backups/pgdata-2026-11-05-before-po-links
// @ts-nocheck
import fs from "node:fs";
import { getDb } from "../src/lib/db";
(async () => {
  const db = await getDb();
  const all = JSON.parse(fs.readFileSync("../data/po-quote-links-proposal-2026-11-05.json", "utf8"));
  const todo = all.filter((r) => (r.level === "high" || r.level === "medium") && !r.moves);
  const undo: number[] = []; let n = 0;
  await db.query("BEGIN");
  try {
    for (const r of todo) {
      const res = await db.query("UPDATE purchase_orders SET quote_id=$2 WHERE id=$1 AND quote_id IS NULL RETURNING id", [r.po_id, r.quote_id]);
      if (res.rows.length) { undo.push(r.po_id); n++; await db.query("INSERT INTO activity (enquiry_id, action, detail) VALUES ($1,'PO linked to its quotation (matched from the records)',$2)", [r.from_enquiry, `${r.po_no ?? "PO"} -> ${r.quote_no}: ${r.why.join("; ")}`]); }
    }
    await db.query("COMMIT");
    fs.writeFileSync("../data/po-quote-links-undo-2026-11-05.json", JSON.stringify(undo));
    console.log("linked", n, "of", todo.length);
    console.log("POs still without a quotation link:", (await db.query("SELECT count(*)::int n FROM purchase_orders WHERE quote_id IS NULL")).rows[0].n, "| with link:", (await db.query("SELECT count(*)::int n FROM purchase_orders WHERE quote_id IS NOT NULL")).rows[0].n);
  } catch (e) { await db.query("ROLLBACK"); console.log("FAILED", String(e.message)); }
  process.exit(0);
})();
