// A) SPLIT: a billing placeholder (made from Tally / Credflow, nothing but money on it) that holds several invoices becomes ONE ROW PER TAX INVOICE.
//    The earliest invoice stays on the original row; every other invoice gets its own new row (same client, no enquiry on file, dated by its invoice).
//    Each invoice's own receipts (payments tied to it) move with it; a mail that names exactly one of the invoices moves to that invoice's row (with its files).
// B) LINK: mails of the same client that carry the SAME AMOUNT as an invoice (before GST or total), dated before it (or just after), are linked to the invoice's row, marked "evidence:client+amount+date".
//    A mail goes to ONE invoice (the nearest after it); a tie is skipped. Mails already on a real enquiry are never taken. Nothing is recorded as a PO / PI / quotation: that stays with the label approval.
// Dry run by default (prints counts); APPLY=1 writes, in one transaction. Undo: data/undo-reconcile-invoices-2026-11-11.json. Stop the app first.
// @ts-nocheck
import fs from "fs";
import { getDb } from "../src/lib/db";
(async () => {
  const db = await getDb();
  const q = async (s: string, p: any[] = []) => (await db.query(s, p)).rows;
  const nameMap = new Map<number, string[]>(); // invoice id -> mails that name it (audit of 11 Nov)
  try { for (const r of JSON.parse(fs.readFileSync("C:/AshokaRolls/data/audit-invoice-to-mail-2026-11-11.json", "utf8"))) nameMap.set(r.id, r.mails.map((m) => m.k)); } catch { /* none */ }
  const matches = JSON.parse(fs.readFileSync("C:/AshokaRolls/data/match-invoices-to-mails-wide-2026-11-11.json", "utf8"));

  // ---------- A: the split plan
  const holders = await q(`SELECT e.id, e.client_id FROM enquiries e WHERE e.source IN ('Tally','Invoice (Credflow)') AND e.duplicate_of IS NULL
      AND (SELECT count(*) FROM invoices i WHERE i.enquiry_id=e.id) >= 2
      AND NOT EXISTS (SELECT 1 FROM quotes x WHERE x.enquiry_id=e.id AND NOT x.is_test) AND NOT EXISTS (SELECT 1 FROM purchase_orders p WHERE p.enquiry_id=e.id) AND NOT EXISTS (SELECT 1 FROM proforma_invoices p WHERE p.enquiry_id=e.id)`);
  const plan: { holder: number; invs: any[] }[] = [];
  for (const h of holders) plan.push({ holder: h.id, invs: await q(`SELECT id, invoice_no, invoice_date::text d FROM invoices WHERE enquiry_id=$1 ORDER BY invoice_date NULLS LAST, id`, [h.id]) });
  const newRows = plan.reduce((n, p) => n + p.invs.length - 1, 0);
  console.log(`A) billing placeholders holding 2+ invoices: ${plan.length}; new rows to create (one per extra invoice): ${newRows}`);

  // ---------- B: the link plan (computed against the post-split rows, so it is resolved after A)
  const kindOk = (k: string, inv: any) => k !== "other" || (Math.round(inv.amt) % 100 !== 0 && Math.round(inv.amt / 1.18) % 100 !== 0);
  const cand = new Map<string, { inv: number; gap: number; kind: string }[]>();
  for (const m of matches) for (const [kind, arr] of Object.entries(m.hits)) { if (!kindOk(kind, m)) continue; for (const h of arr as any[]) (cand.get(h.mail) ?? cand.set(h.mail, []).get(h.mail)!).push({ inv: m.id, gap: h.gap, kind }); }
  const chosen = new Map<string, { inv: number; kind: string }>(); let ties = 0;
  for (const [mail, list] of cand) {
    const ahead = list.filter((x) => x.gap >= 0).sort((a, b) => a.gap - b.gap), pool = ahead.length ? ahead : list.sort((a, b) => Math.abs(a.gap) - Math.abs(b.gap));
    if (pool.length > 1 && pool[0].gap === pool[1].gap && pool[0].inv !== pool[1].inv) { ties++; continue; }
    chosen.set(mail, { inv: pool[0].inv, kind: pool[0].kind });
  }
  console.log(`B) mails with a same-client same-amount match: ${cand.size}; linkable to exactly one invoice: ${chosen.size}; skipped (tie between invoices): ${ties}`);
  if (process.env.APPLY !== "1") { console.log("DRY RUN - nothing written"); process.exit(0); }

  const undo = { newEnquiries: [] as number[], invoiceMoves: [] as any[], paymentMoves: [] as any[], mailMoves: [] as any[], docMoves: [] as any[], links: [] as any[] };
  await db.transaction(async (tx) => {
    // ----- A
    for (const p of plan) {
      const o = (await tx.query("SELECT * FROM enquiries WHERE id=$1", [p.holder])).rows[0];
      const invIds = p.invs.map((x) => x.id);
      const rowOf = new Map<number, number>(); rowOf.set(p.invs[0].id, p.holder);
      await tx.query("UPDATE enquiries SET enquiry_date=$2::date WHERE id=$1 AND $2::date IS NOT NULL", [p.holder, p.invs[0].d]);
      for (const inv of p.invs.slice(1)) {
        const paid = (await tx.query("SELECT 1 FROM payments WHERE invoice_id=$1 LIMIT 1", [inv.id])).rows.length > 0;
        const ne = (await tx.query(
          `INSERT INTO enquiries (enquiry_no, client_id, contact_id, enquiry_date, received_at, source, enquiry_type, jobwork_types, stage, sales_manager_id, status, remarks, dormant, no_enquiry_on_file, with_mgr, address_id, assigned_at)
           VALUES ($1,$2,$3,$4::date,$5,$6,$7,$8,$9,$10,'won',$11,false,true,false,$12,$13) RETURNING id`,
          [`TLY/${o.client_id}-${inv.id}`, o.client_id, o.contact_id, inv.d, o.received_at, o.source, o.enquiry_type, o.jobwork_types, paid ? "paid" : "invoiced", o.sales_manager_id, o.remarks, o.address_id, o.assigned_at])).rows[0].id;
        undo.newEnquiries.push(ne); rowOf.set(inv.id, ne);
        await tx.query("UPDATE invoices SET enquiry_id=$2 WHERE id=$1", [inv.id, ne]); undo.invoiceMoves.push({ id: inv.id, from: p.holder, to: ne });
        const pm = (await tx.query("UPDATE payments SET enquiry_id=$3 WHERE invoice_id=$1 AND enquiry_id=$2 RETURNING id", [inv.id, p.holder, ne])).rows; for (const x of pm) undo.paymentMoves.push({ id: x.id, from: p.holder, to: ne });
        await tx.query("INSERT INTO activity (enquiry_id, action, detail) VALUES ($1,'Split from a billing placeholder',$2)", [ne, `one row per tax invoice: ${inv.invoice_no} (from ${o.enquiry_no})`]);
      }
      // mails that name exactly one of this placeholder's invoices follow that invoice
      const mails = (await tx.query("SELECT gmail_msg_id k FROM emails WHERE enquiry_id=$1", [p.holder])).rows.map((r) => r.k);
      for (const k of mails) {
        const named = invIds.filter((id) => (nameMap.get(id) ?? []).includes(k));
        if (named.length === 1 && rowOf.get(named[0]) !== p.holder) {
          const to = rowOf.get(named[0]);
          await tx.query("UPDATE emails SET enquiry_id=$2 WHERE gmail_msg_id=$1", [k, to]); undo.mailMoves.push({ k, from: p.holder, to });
          const dm = (await tx.query("UPDATE documents SET enquiry_id=$3 WHERE gmail_msg_id=$1 AND enquiry_id=$2 RETURNING id", [k, p.holder, to])).rows; for (const x of dm) undo.docMoves.push({ id: x.id, from: p.holder, to });
        }
      }
    }
    // ----- B
    for (const [mail, c] of chosen) {
      const inv = (await tx.query("SELECT i.enquiry_id e, e.client_id cl, e.source src FROM invoices i JOIN enquiries e ON e.id=i.enquiry_id WHERE i.id=$1", [c.inv])).rows[0];
      const m = (await tx.query("SELECT m.enquiry_id e, m.client_id cl, m.matched_by mb, e2.source src FROM emails m LEFT JOIN enquiries e2 ON e2.id=m.enquiry_id WHERE m.gmail_msg_id=$1", [mail])).rows[0];
      if (!inv || !m || m.cl !== inv.cl) continue;
      if (m.e !== null && !["Tally", "Invoice (Credflow)"].includes(m.src ?? "")) continue; // never take a mail from a real enquiry
      if (m.e === inv.e) continue;
      await tx.query("UPDATE emails SET enquiry_id=$2, matched_by='evidence:client+amount+date' WHERE gmail_msg_id=$1", [mail, inv.e]);
      undo.links.push({ k: mail, from: m.e, mb: m.mb, to: inv.e, kind: c.kind });
    }
  });
  fs.writeFileSync("C:/AshokaRolls/data/undo-reconcile-invoices-2026-11-11.json", JSON.stringify(undo));
  console.log(`DONE: new rows ${undo.newEnquiries.length}, invoices moved ${undo.invoiceMoves.length}, payments moved ${undo.paymentMoves.length}, mails moved with their invoice ${undo.mailMoves.length}, mails linked on evidence ${undo.links.length}`);
  process.exit(0);
})();
