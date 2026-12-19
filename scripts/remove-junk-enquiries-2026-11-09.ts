// Removes the junk enquiries (made by the app from promos / alerts / offers) that pass the safety rules in src/lib/cleanup.ts. Approved by the person on 2026-11-09.
// Saves an undo file first. Prints what it removed and what the safety rules kept. Stop the app first.
// @ts-nocheck
import { listJunk, removeJunk, JUNK_WHERE } from "../src/lib/cleanup";
import { query } from "../src/lib/db";
(async () => {
  const rows = await listJunk();
  console.log("matching the junk rule AND the safety rules:", rows.length);
  // what the safety rules kept: the old (looser) rule minus the new one
  const loose = await query(`SELECT e.id, c.name AS company, e.subject FROM enquiries e LEFT JOIN clients c ON c.id=e.client_id WHERE e.source ILIKE 'Email%' AND e.duplicate_of IS NULL
    AND NOT EXISTS (SELECT 1 FROM quotes q WHERE q.enquiry_id=e.id) AND NOT EXISTS (SELECT 1 FROM purchase_orders p WHERE p.enquiry_id=e.id) AND NOT EXISTS (SELECT 1 FROM proforma_invoices pi WHERE pi.enquiry_id=e.id) AND NOT EXISTS (SELECT 1 FROM invoices iv WHERE iv.enquiry_id=e.id) AND NOT EXISTS (SELECT 1 FROM enquiry_rolls r WHERE r.enquiry_id=e.id)
    AND (e.subject ~* '(cibil|alert|webinar|expo|exhibition|newsletter|offer|discount|freight|invitation|greetings|diwali|summit|auction|listing|cashback|survey|partner|introduction|unsubscribe)' OR EXISTS (SELECT 1 FROM clients c2 WHERE c2.id=e.client_id AND (c2.hidden OR COALESCE(c2.not_a_company,false))))`);
  const keep = new Set(rows.map((r) => r.id));
  const kept = loose.filter((r) => !keep.has(r.id));
  console.log("KEPT by the safety rules (left alone):", kept.length);
  for (const k of kept.slice(0, 40)) console.log("   keep |", String(k.company ?? "-").slice(0, 38), "|", String(k.subject ?? "-").slice(0, 70));
  if (process.argv.includes("--apply")) {
    const r = await removeJunk(rows.map((x) => x.id));
    console.log("REMOVED:", r.removed, "| skipped:", r.skipped, "| undo file:", r.undoFile);
  }
  process.exit(0);
})();
