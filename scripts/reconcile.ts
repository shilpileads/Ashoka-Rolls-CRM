// Brings every enquiry's stored status in line with its real records. It only ever moves an enquiry FORWARD to what the records prove
// (a sent quotation, a PO, a proforma, an invoice, a payment) and clears the "with manager" flag once a quotation has gone to the client.
// It never moves anything backwards and never touches lost / dormant ones. App STOPPED.
//   npx tsx scripts/reconcile.ts          -> counts and examples
//   npx tsx scripts/reconcile.ts --apply  -> writes (an undo file with the old values is saved first)
import fs from "node:fs";
import path from "node:path";
import { query, run } from "../src/lib/db";

const APPLY = process.argv.includes("--apply");
const ORDER = ["enquiry", "quoted", "revised", "po", "pi", "invoiced", "paid"];

interface R { id: number; no: string; client: string; stage: string; status: string; with_mgr: boolean; dormant: boolean;
  sent: boolean; rev: number; po: boolean; pi: boolean; inv: boolean; pay: boolean }

(async () => {
  const rows = await query<R>(
    `SELECT e.id, e.enquiry_no AS no, c.name AS client, e.stage, e.status, e.with_mgr, e.dormant,
       EXISTS (SELECT 1 FROM quotes q WHERE q.enquiry_id=e.id AND NOT q.is_test AND (q.sent_at IS NOT NULL OR q.status='sent')) AS sent,
       COALESCE((SELECT max(revision) FROM quotes q WHERE q.enquiry_id=e.id AND NOT q.is_test AND (q.sent_at IS NOT NULL OR q.status='sent')),0)::int AS rev,
       EXISTS (SELECT 1 FROM purchase_orders p WHERE p.enquiry_id=e.id) AS po, EXISTS (SELECT 1 FROM proforma_invoices p WHERE p.enquiry_id=e.id) AS pi,
       EXISTS (SELECT 1 FROM invoices i WHERE i.enquiry_id=e.id) AS inv, EXISTS (SELECT 1 FROM payments p WHERE p.enquiry_id=e.id) AS pay
     FROM enquiries e JOIN clients c ON c.id=e.client_id WHERE e.duplicate_of IS NULL`);
  const changes: { id: number; label: string; from: Partial<R>; to: Partial<R>; why: string }[] = [];
  for (const r of rows) {
    if (r.status === "lost" || r.dormant) continue;
    let stage = r.stage, status = r.status, wm = r.with_mgr; const why: string[] = [];
    const proven = r.inv ? "invoiced" : r.pay ? "paid" : r.pi ? "pi" : r.po ? "po" : r.sent ? (r.rev > 0 ? "revised" : "quoted") : null;
    if (proven && ORDER.indexOf(proven) > ORDER.indexOf(stage)) { stage = proven; why.push(`records show ${proven}`); }
    if ((r.po || r.pi || r.inv || r.pay) && status === "open") { status = "won"; why.push("an order / bill exists"); }
    if (r.sent && wm) { wm = false; why.push("quotation already sent to the client"); }
    if (stage !== r.stage || status !== r.status || wm !== r.with_mgr) changes.push({ id: r.id, label: `${r.client} ${r.no}`, from: { stage: r.stage, status: r.status, with_mgr: r.with_mgr }, to: { stage, status, with_mgr: wm }, why: why.join("; ") });
  }
  const tally: Record<string, number> = {};
  for (const c of changes) { const k = `${c.from.stage}/${c.from.status}${c.from.with_mgr ? "+mgr" : ""} -> ${c.to.stage}/${c.to.status}${c.to.with_mgr ? "+mgr" : ""}`; tally[k] = (tally[k] ?? 0) + 1; }
  console.log(`enquiries checked: ${rows.length}; would change: ${changes.length}`);
  console.log(JSON.stringify(Object.entries(tally).sort((a, b) => b[1] - a[1]).slice(0, 14), null, 0));
  console.log("examples:", changes.slice(0, 6).map((c) => `${c.label} [${c.why}]`).join(" | "));
  if (!APPLY) process.exit(0);
  fs.writeFileSync(path.resolve(process.cwd(), "..", "data", "reconcile-undo-2026-10-22.json"), JSON.stringify(changes.map((c) => ({ id: c.id, ...c.from })), null, 1));
  for (const c of changes) await run("UPDATE enquiries SET stage=$2, status=$3, with_mgr=$4 WHERE id=$1", [c.id, c.to.stage, c.to.status, c.to.with_mgr]);
  console.log("written");
  process.exit(0);
})();
