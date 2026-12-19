// 1) MERGE the two A to Z company records (same customer: Tally's own receipt narration says "A TO Z PRINT PACK SOLUTION"): #346 into #2 (the app's mergeClients).
// 2) MATCH every Tally receipt (a payment with no invoice) to its invoice: same client, same amount (the invoice total, within Rs 1), invoice dated on / before the receipt (up to 15 months), oldest unpaid invoice first.
//    The payment then sits on the invoice's own row. A billing placeholder left with nothing at all is removed.
// 3) RECEIPT COPIES: for every Tally receipt, a readable one-page copy of the voucher (voucher no., date, received from, amount, the bank narration, the invoice it pays) is saved as a file and attached
//    (document kind 'receipt') to the invoice's row, so the Paid column can open it.
// Dry run by default; APPLY=1 writes. Undo: data/undo-receipts-2026-11-11.json. Stop the app first.
// @ts-nocheck
import fs from "fs";
import path from "path";
import { getDb } from "../src/lib/db";
import { mergeClients } from "../src/lib/tally";
const DIRS = [["AHM-CURRENT-FULL", "Ashoka Rolls LLP - Ahmedabad (current)"], ["AHM-OLD-FULL", "Ashoka Rubber Rolls LLP - Ahmedabad (old)"], ["GHAZIABAD", "Ashoka Rolls LLP - Ghaziabad"]];
const esc = (s: string) => String(s ?? "").replace(/&#13;|&#10;/g, " ").replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#4;/g, "").replace(/\s+/g, " ").trim();
const html = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
(async () => {
  const db = await getDb();
  const q = async (s: string, p: any[] = []) => (await db.query(s, p)).rows;
  const dry = process.env.APPLY !== "1";
  const undo: any = { merged: null, payments: [], deletedEnquiries: [], docs: [] };

  // ---------- matching plan (on the state AFTER the merge, so the plan merges #346 into #2 virtually)
  const clientOf = (id: number) => (id === 346 ? 2 : id);
  const pays = (await q(`SELECT p.id, p.enquiry_id, p.paid_on::text d, p.amount::float8 a, p.reference ref, e.client_id FROM payments p JOIN enquiries e ON e.id=p.enquiry_id WHERE p.invoice_id IS NULL AND p.mode ILIKE '%tally%' ORDER BY p.paid_on, p.id`));
  const invs = (await q(`SELECT i.id, i.enquiry_id, i.invoice_no, i.invoice_date::text d, i.amount::float8 a, e.client_id, (SELECT count(*) FROM payments y WHERE y.invoice_id=i.id)::int paid FROM invoices i JOIN enquiries e ON e.id=i.enquiry_id WHERE i.tally_guid IS NOT NULL ORDER BY i.invoice_date, i.id`));
  const byClient = new Map<number, any[]>(); for (const i of invs) (byClient.get(clientOf(i.client_id)) ?? byClient.set(clientOf(i.client_id), []).get(clientOf(i.client_id))!).push(i);
  const used = new Set<number>(); const match: { pay: any; inv: any }[] = [];
  for (const p of pays) {
    const list = byClient.get(clientOf(p.client_id)) ?? [];
    const gap = (i: any) => (Date.parse(p.d) - Date.parse(i.d)) / 86400000;
    const c = list.find((i) => !used.has(i.id) && !i.paid && Math.abs(i.a - p.a) <= 1 && gap(i) >= -3 && gap(i) <= 450);
    if (c) { used.add(c.id); match.push({ pay: p, inv: c }); }
  }
  console.log(`receipts (payments with no invoice): ${pays.length}; matched to an invoice of the same client and amount: ${match.length}; left alone: ${pays.length - match.length}`);
  const az = match.find((m) => clientOf(m.pay.client_id) === 2);
  console.log("A to Z:", JSON.stringify(az ? { receipt: az.pay.ref, amount: az.pay.a, invoice: az.inv.invoice_no } : "no match"));

  // ---------- the vouchers (for the readable copies): index the Receipt vouchers of the three exports
  const vmap = new Map<string, any>(); const vday = new Map<string, any[]>();
  for (const [dir, company] of DIRS) {
    const folder = path.join("C:/AshokaRolls/data/tally-sync", dir);
    const f = fs.readdirSync(folder).find((x) => /vouchers_FY_ALL\.xml$/.test(x)); if (!f) continue;
    const data = fs.readFileSync(path.join(folder, f), "utf8");
    for (const m of data.matchAll(/<VOUCHER\b[\s\S]*?<\/VOUCHER>/g)) {
      const v = m[0]; if (!/<VOUCHERTYPENAME>Receipt</.test(v)) continue;
      const g = (t: string) => (v.match(new RegExp(`<${t}[^>]*>([^<]*)`))?.[1] ?? "");
      const date = g("DATE"), num = g("VOUCHERNUMBER"); const amt = Math.abs(parseFloat((v.match(/<AMOUNT>([^<]*)/)?.[1] ?? "0"))) || 0;
      const rec = { company, num, date, party: esc(g("PARTYLEDGERNAME")), narration: esc(g("NARRATION")), amt, guid: g("GUID") };
      const iso = `${date.slice(0, 4)}-${date.slice(4, 6)}-${date.slice(6, 8)}`;
      vmap.set(`${num}|${iso}|${Math.round(amt)}`, rec);
      (vday.get(`${iso}|${Math.round(amt)}`) ?? vday.set(`${iso}|${Math.round(amt)}`, []).get(`${iso}|${Math.round(amt)}`)!).push(rec);
    }
  }
  console.log("Tally receipt vouchers indexed:", vmap.size);
  const allPays = await q(`SELECT p.id, p.enquiry_id, p.paid_on::text d, p.amount::float8 a, p.reference ref, e.client_id FROM payments p JOIN enquiries e ON e.id=p.enquiry_id WHERE p.mode ILIKE '%tally%'`);
  const nm = (x: string) => String(x ?? '').toLowerCase().replace(/[^a-z0-9]/g, '');
  const cnames = new Map<number, Set<string>>(); for (const c of await q(`SELECT id, name, tally_name FROM clients`)) cnames.set(c.id, new Set([nm(c.name), nm(c.tally_name)].filter(Boolean)));
  for (const a of await q(`SELECT client_id, alias FROM client_aliases`)) cnames.get(a.client_id)?.add(nm(a.alias));
  const findV = (p: any) => { const list = vday.get(`${p.d}|${Math.round(p.a)}`) ?? []; const byNo = vmap.get(`${p.ref}|${p.d}|${Math.round(p.a)}`); const names = cnames.get(p.client_id) ?? new Set(); const byName = list.filter((v) => names.has(nm(v.party))); return (byNo && (list.length < 2 || names.has(nm(byNo.party)))) ? byNo : byName.length === 1 ? byName[0] : list.length === 1 ? list[0] : byNo ?? null; };
  const hasV = allPays.filter((p) => findV(p)).length;
  console.log(`receipts in the app that have a readable voucher in the exports: ${hasV} of ${allPays.length}`);
  if (dry) { console.log("DRY RUN - nothing written"); process.exit(0); }

  fs.mkdirSync("C:/AshokaRolls/data/attachments/receipts", { recursive: true });
  // 1) merge
  const two = (await q("SELECT id FROM clients WHERE id IN (2,346)")).length;
  if (two === 2) { undo.merged = { from: 346, into: 2 }; await mergeClients(346, 2); }
  // 2) match: move each payment to its invoice's row
  const matchedPayIds = new Set<number>();
  await db.transaction(async (tx) => {
    for (const m of match) {
      await tx.query("UPDATE payments SET invoice_id=$2, enquiry_id=$3 WHERE id=$1", [m.pay.id, m.inv.id, m.inv.enquiry_id]);
      undo.payments.push({ id: m.pay.id, from: m.pay.enquiry_id, invoice: m.inv.id }); matchedPayIds.add(m.pay.id);
    }
    // billing placeholders left with nothing at all are removed
    const empties = (await tx.query(`SELECT e.id, e.enquiry_no FROM enquiries e WHERE e.source IN ('Tally','Invoice (Credflow)') AND e.duplicate_of IS NULL
      AND NOT EXISTS (SELECT 1 FROM invoices x WHERE x.enquiry_id=e.id) AND NOT EXISTS (SELECT 1 FROM payments x WHERE x.enquiry_id=e.id) AND NOT EXISTS (SELECT 1 FROM emails x WHERE x.enquiry_id=e.id)
      AND NOT EXISTS (SELECT 1 FROM documents x WHERE x.enquiry_id=e.id) AND NOT EXISTS (SELECT 1 FROM quotes x WHERE x.enquiry_id=e.id) AND NOT EXISTS (SELECT 1 FROM purchase_orders x WHERE x.enquiry_id=e.id)
      AND NOT EXISTS (SELECT 1 FROM proforma_invoices x WHERE x.enquiry_id=e.id) AND NOT EXISTS (SELECT 1 FROM jobcards x WHERE x.enquiry_id=e.id)`)).rows;
    for (const e of empties) { undo.deletedEnquiries.push((await tx.query("SELECT * FROM enquiries WHERE id=$1", [e.id])).rows[0]); await tx.query("DELETE FROM enquiries WHERE id=$1", [e.id]); }
  });
  // 3) the readable copies
  const invNo = new Map<number, string>(); for (const i of invs) invNo.set(i.id, i.invoice_no);
  let made = 0;
  for (const p of await q(`SELECT p.id, p.enquiry_id, p.paid_on::text d, p.amount::float8 a, p.reference ref, p.invoice_id, e.client_id FROM payments p JOIN enquiries e ON e.id=p.enquiry_id WHERE p.mode ILIKE '%tally%'`)) {
    const v = findV(p); if (!v) continue;
    const inr = (n: number) => "Rs " + Math.round(n).toLocaleString("en-IN");
    const dt = `${v.date.slice(6, 8)}-${v.date.slice(4, 6)}-${v.date.slice(0, 4)}`;
    const body = `<!doctype html><meta charset="utf-8"><title>Receipt ${html(v.num)} - ${html(v.party)}</title><style>body{font:15px Arial,sans-serif;color:#000;max-width:640px;margin:40px auto;padding:0 20px}h1{font-size:20px;margin:0 0 4px}table{border-collapse:collapse;width:100%;margin-top:14px}td{border:1px solid #999;padding:8px 10px;vertical-align:top}td:first-child{width:180px;font-weight:bold;background:#f3f3f3}.n{margin-top:18px;font-size:12px;color:#333}</style>
<h1>Receipt voucher</h1><div>Copy of the entry in Tally: ${html(v.company)}</div>
<table><tr><td>Voucher no.</td><td>${html(v.num)}</td></tr><tr><td>Date</td><td>${dt}</td></tr><tr><td>Received from</td><td>${html(v.party)}</td></tr><tr><td>Amount</td><td>${inr(v.amt)}</td></tr>
<tr><td>Bank narration</td><td>${html(v.narration) || "-"}</td></tr><tr><td>Pays invoice</td><td>${p.invoice_id ? html(invNo.get(p.invoice_id) ?? "") : "not matched to an invoice (no bill reference in Tally)"}</td></tr></table>
<div class="n">Made by the app from the Tally export; it is a copy of the Tally voucher, not a bank document.</div>`;
    const file = `C:/AshokaRolls/data/attachments/receipts/receipt-${p.id}.html`;
    fs.writeFileSync(file, body);
    const url = "file:///" + file;
    if (!(await q("SELECT 1 FROM documents WHERE enquiry_id=$1 AND url=$2", [p.enquiry_id, url])).length) {
      const d = (await q("INSERT INTO documents (enquiry_id, client_id, kind, name, url) VALUES ($1,$2,'receipt',$3,$4) RETURNING id", [p.enquiry_id, p.client_id, `Receipt ${v.num}`, url]))[0];
      undo.docs.push(d.id); made++;
    }
  }
  fs.writeFileSync("C:/AshokaRolls/data/undo-receipts-2026-11-11.json", JSON.stringify(undo));
  console.log(`DONE: merged=${two === 2}, receipts moved to their invoice ${match.length}, empty placeholders removed ${undo.deletedEnquiries.length}, receipt copies attached ${made}`);
  process.exit(0);
})();
