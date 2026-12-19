// Ties each tax invoice (from Tally or Credflow) to the REAL enquiry it belongs to, when the records prove it.
// Tally vouchers carry no PO number, so the proof is: same company, the invoice comes after the enquiry's quotation / PO, and the amount agrees with the
// quotation or PO value (with or without 18% GST, within 1.5%). Every match gets a reason; anything uncertain is left where it is.
// App STOPPED.   npx tsx scripts/match-invoices.ts          -> counts and examples
//                npx tsx scripts/match-invoices.ts --apply  -> moves the invoices (and their payments), saves an undo file
import fs from "node:fs";
import path from "node:path";
import { query, run } from "../src/lib/db";

const APPLY = process.argv.includes("--apply");
const TOL = 0.015;

interface Inv { id: number; enquiry_id: number; client_id: number; no: string | null; d: string; amt: number; esrc: string | null }
interface Cand { id: number; client_id: number; no: string; src: string | null; value: number; anchor: string; has_inv: boolean }

(async () => {
  // invoices that sit on a record made FROM the invoice itself (Tally / Credflow placeholders)
  const invs = await query<Inv>(
    `SELECT i.id, i.enquiry_id, e.client_id, i.invoice_no AS no, i.invoice_date::text AS d, i.amount::float8 AS amt, e.source AS esrc
     FROM invoices i JOIN enquiries e ON e.id=i.enquiry_id
     WHERE e.duplicate_of IS NULL AND (e.source IN ('Tally','Invoice (Credflow)') OR e.enquiry_no LIKE 'TLY/%') AND i.amount > 0 AND i.invoice_date IS NOT NULL`);
  // real enquiries: made from a mail, typed in, or from the master sheet, that have a quotation or a PO with a value
  const cands = await query<Cand>(
    `SELECT e.id, e.client_id, e.enquiry_no AS no, e.source AS src,
            GREATEST(COALESCE((SELECT sum(p.value) FROM purchase_orders p WHERE p.enquiry_id=e.id),0),
                     COALESCE((SELECT q.subtotal FROM quotes q WHERE q.enquiry_id=e.id AND NOT q.is_test ORDER BY q.revision DESC, q.id DESC LIMIT 1),0))::float8 AS value,
            COALESCE((SELECT min(p.po_date) FROM purchase_orders p WHERE p.enquiry_id=e.id), (SELECT min(q.quote_date) FROM quotes q WHERE q.enquiry_id=e.id AND NOT q.is_test), e.enquiry_date)::text AS anchor,
            EXISTS (SELECT 1 FROM invoices i WHERE i.enquiry_id=e.id) AS has_inv
     FROM enquiries e WHERE e.duplicate_of IS NULL AND COALESCE(e.source,'') NOT IN ('Tally','Invoice (Credflow)') AND e.enquiry_no NOT LIKE 'TLY/%'
       AND (EXISTS (SELECT 1 FROM purchase_orders p WHERE p.enquiry_id=e.id AND p.value>0) OR EXISTS (SELECT 1 FROM quotes q WHERE q.enquiry_id=e.id AND NOT q.is_test AND q.subtotal>0))`);
  const byClient = new Map<number, Cand[]>();
  for (const c of cands) (byClient.get(c.client_id) ?? byClient.set(c.client_id, []).get(c.client_id)!).push(c);
  const day = (s: string) => Date.parse(s.slice(0, 10)) / 86_400_000;
  const close = (a: number, b: number) => b > 0 && Math.abs(a - b) <= TOL * a;

  const matches: { inv: Inv; to: Cand; why: string }[] = [];
  const stat = { total: invs.length, noCandidates: 0, noAmount: 0, ambiguous: 0, matched: 0 };
  const why: Record<string, number> = {};
  for (const iv of invs) {
    const list = byClient.get(iv.client_id);
    if (!list) { stat.noCandidates++; continue; }
    const ok: { c: Cand; r: string; gap: number }[] = [];
    for (const c of list) {
      const gap = day(iv.d) - day(c.anchor);
      if (gap < -5 || gap > 540) continue;
      const r = close(iv.amt, c.value * 1.18) ? "amount = quotation/PO + 18% GST" : close(iv.amt, c.value) ? "amount = quotation/PO value" : null;
      if (r) ok.push({ c, r, gap });
    }
    if (!ok.length) { stat.noAmount++; continue; }
    ok.sort((a, b) => a.gap - b.gap);
    // one clear winner: a single candidate, or one that is clearly the nearest in date
    if (ok.length > 1 && Math.abs(ok[0].gap - ok[1].gap) < 7 && ok[0].c.id !== ok[1].c.id) { stat.ambiguous++; continue; }
    matches.push({ inv: iv, to: ok[0].c, why: ok[0].r }); stat.matched++; why[ok[0].r] = (why[ok[0].r] ?? 0) + 1;
  }
  console.log(JSON.stringify(stat), JSON.stringify(why));
  const perEnq = new Set(matches.map((m) => m.to.id)).size;
  console.log(`invoices that would move: ${matches.length}, onto ${perEnq} real enquiries`);
  console.log("examples:", matches.slice(0, 6).map((m) => `${m.inv.no} ${m.inv.d} Rs ${Math.round(m.inv.amt)} -> ${m.to.no} (${m.why})`).join(" | "));
  if (!APPLY) process.exit(0);
  fs.writeFileSync(path.resolve(process.cwd(), "..", "data", "match-invoices-undo-2026-10-23.json"), JSON.stringify(matches.map((m) => ({ invoice: m.inv.id, was: m.inv.enquiry_id, now: m.to.id }))));
  for (const m of matches) {
    await run("UPDATE invoices SET enquiry_id=$2 WHERE id=$1", [m.inv.id, m.to.id]);
    await run("UPDATE payments SET enquiry_id=$2 WHERE invoice_id=$1", [m.inv.id, m.to.id]);
  }
  // a placeholder that has nothing left on it goes out of the lists (recoverable)
  const emptied = await query<{ id: number }>(
    `UPDATE enquiries e SET duplicate_of=e.id WHERE e.duplicate_of IS NULL AND (e.source IN ('Tally','Invoice (Credflow)') OR e.enquiry_no LIKE 'TLY/%')
       AND NOT EXISTS (SELECT 1 FROM invoices x WHERE x.enquiry_id=e.id) AND NOT EXISTS (SELECT 1 FROM payments x WHERE x.enquiry_id=e.id)
       AND NOT EXISTS (SELECT 1 FROM quotes x WHERE x.enquiry_id=e.id) AND NOT EXISTS (SELECT 1 FROM purchase_orders x WHERE x.enquiry_id=e.id)
       AND NOT EXISTS (SELECT 1 FROM emails x WHERE x.enquiry_id=e.id) AND e.id = ANY($1::int[]) RETURNING e.id`, [[...new Set(matches.map((m) => m.inv.enquiry_id))]]);
  console.log(`moved ${matches.length} invoices; placeholders now empty and hidden: ${emptied.length}`);
  process.exit(0);
})();
