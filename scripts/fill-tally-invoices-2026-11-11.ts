// Fills each Tally invoice from ITS OWN Tally voucher (matched by the voucher's GUID): the sales ledger(s) become the invoice's lines (so Basic / GST / Total show on the invoice page),
// the GST rate and IGST-or-CGST+SGST are read from the GST ledgers, and a readable copy of the Tally entry is saved and set as the invoice's document.
// Only invoices that have NO lines yet are touched. Dry run by default; APPLY=1 writes. Undo: data/undo-tally-invoices-2026-11-11.json. Stop the app first.
// @ts-nocheck
import fs from "fs";
import path from "path";
import { getDb } from "../src/lib/db";
const FILES = [["AHM-CURRENT-FULL", "Ashoka Rolls LLP - Ahmedabad (current)"], ["AHM-OLD-FULL", "Ashoka Rubber Rolls LLP - Ahmedabad (old)"], ["GHAZIABAD", "Ashoka Rolls LLP - Ghaziabad"]];
const clean = (s: string) => String(s ?? "").replace(/&#13;|&#10;/g, " ").replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#4;/g, "").replace(/\s+/g, " ").trim();
const h = (s: string) => String(s ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
const TAX = /(^|\W)(c?gst|sgst|igst|utgst|tcs|tds|cess)(\W|$)/i, ROUND = /round/i;
const JOB = /job\s*work/i;                                                   // "Sales (Jobwork) 998898", "JOB WORK LOCAL @ 18%", "JOB WORK CENTRAL @18%"
const GOODS = /^(sales?|sales interstate.*|mtt sale|export sales?|.*deemed exports.*)$/i;   // a sale of goods
const NOT_SALE = /(stock transfer|fixed assets|freight|packing|insur|consultation|bank charges)/i;
const workOf = (v: any): "jobwork" | "new_roll" | null => { const names = v.sales.map((e: any) => e.name); if (names.some((n: string) => JOB.test(n))) return "jobwork"; if (names.some((n: string) => GOODS.test(n.trim()))) return "new_roll"; return null; };
(async () => {
  const db = await getDb();
  const q = async (s: string, p: any[] = []) => (await db.query(s, p)).rows;
  const vouchers = new Map<string, any>();
  for (const [dir, company] of FILES) {
    const folder = path.join("C:/AshokaRolls/data/tally-sync", dir);
    const f = fs.readdirSync(folder).find((x) => /vouchers_FY_ALL\.xml$/.test(x)); if (!f) continue;
    const data = fs.readFileSync(path.join(folder, f), "utf8");
    for (const m of data.matchAll(/<VOUCHER\b[\s\S]*?<\/VOUCHER>/g)) {
      const v = m[0]; const type = v.match(/<VOUCHERTYPENAME>([^<]*)/)?.[1] ?? ""; if (!/sale/i.test(type)) continue;
      const g = (t: string) => v.match(new RegExp(`<${t}[^>]*>([^<]*)`))?.[1] ?? "";
      const guid = g("GUID"); if (!guid) continue;
      const seen = new Set<string>(); const entries: { name: string; amount: number; pos: boolean }[] = [];
      for (const e of v.matchAll(/<(ALLLEDGERENTRIES|LEDGERENTRIES)\.LIST>([\s\S]*?)<\/\1\.LIST>/g)) {
        const name = clean(e[2].match(/<LEDGERNAME[^>]*>([^<]*)/)?.[1] ?? ""); const amt = parseFloat(e[2].match(/<AMOUNT[^>]*>([^<]*)/)?.[1] ?? "0"); const pos = /<ISDEEMEDPOSITIVE[^>]*>Yes/.test(e[2]);
        const k = name + "|" + amt; if (!name || !amt || seen.has(k)) continue; seen.add(k); entries.push({ name, amount: amt, pos });
      }
      const party = entries.find((e) => e.pos && e.amount < 0);
      const taxes = entries.filter((e) => !e.pos && TAX.test(e.name) && e.amount > 0);
      const sales = entries.filter((e) => !e.pos && e.amount > 0 && !TAX.test(e.name) && !ROUND.test(e.name));
      const round = entries.filter((e) => ROUND.test(e.name)).reduce((t, e) => t + e.amount, 0);
      vouchers.set(guid, { company, type, no: g("VOUCHERNUMBER"), date: g("DATE"), partyName: clean(g("PARTYLEDGERNAME")), narration: clean(g("NARRATION")), place: clean(g("PLACEOFSUPPLY")), total: party ? Math.abs(party.amount) : 0, taxes, sales, round, igst: taxes.some((t) => /igst/i.test(t.name)) });
    }
  }
  console.log("Tally sale vouchers read:", vouchers.size);
  const ln = new Map<string, number>(); for (const v of vouchers.values()) for (const e of v.sales) ln.set(e.name, (ln.get(e.name) ?? 0) + 1);
  console.log("sales ledgers the invoices are booked under (top 30):", JSON.stringify([...ln].sort((a, b) => b[1] - a[1]).slice(0, 30)));
  const invs = await q(`SELECT i.id, i.invoice_no, i.tally_guid, i.pdf_url, i.gst_pct::float8 gst, i.interstate FROM invoices i WHERE i.tally_guid IS NOT NULL AND NOT EXISTS (SELECT 1 FROM invoice_lines l WHERE l.invoice_id=i.id)`);
  const todo = invs.map((i) => ({ i, v: vouchers.get(i.tally_guid) })).filter((x) => x.v && x.v.sales.length);
  const wk: Record<string, number> = {}; for (const v of vouchers.values()) { const k = workOf(v) ?? (v.sales.some((e: any) => NOT_SALE.test(e.name)) ? "not a customer sale (transfer / charge / asset)" : "ledger does not say"); wk[k] = (wk[k] ?? 0) + 1; }
  console.log("what the sales ledger says the work was:", JSON.stringify(wk));
  console.log(`Tally invoices with no lines: ${invs.length}; voucher found by its GUID: ${invs.filter((i) => vouchers.has(i.tally_guid)).length}; with a sales ledger to fill from: ${todo.length}`);
  const ex = todo.find((x) => x.i.invoice_no === "UP/J/25-26/72");
  console.log("UP/J/25-26/72:", JSON.stringify(ex ? { total: ex.v.total, sales: ex.v.sales, taxes: ex.v.taxes, round: ex.v.round, igst: ex.v.igst } : "not found"));
  if (process.env.APPLY !== "1") { console.log("DRY RUN - nothing written"); process.exit(0); }
  await db.query("ALTER TABLE enquiries ADD COLUMN IF NOT EXISTS work_known boolean NOT NULL DEFAULT true");
  fs.mkdirSync("C:/AshokaRolls/data/attachments/tally-invoices", { recursive: true });
  const undo: any[] = []; const inr = (n: number) => "Rs " + n.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  await db.transaction(async (tx) => {
    for (const { i, v } of todo) {
      const basic = v.sales.reduce((t: number, e: any) => t + e.amount, 0), tax = v.taxes.reduce((t: number, e: any) => t + e.amount, 0);
      const pct = basic ? Math.round((tax / basic) * 1000) / 10 : 18;
      const d = v.date; const date = `${d.slice(6, 8)}-${d.slice(4, 6)}-${d.slice(0, 4)}`;
      const rows = [...v.sales.map((e: any) => `<tr><td>${h(e.name)}</td><td class="r">${inr(e.amount)}</td></tr>`), ...v.taxes.map((e: any) => `<tr><td>${h(e.name)}</td><td class="r">${inr(e.amount)}</td></tr>`), v.round ? `<tr><td>Rounded off</td><td class="r">${inr(v.round)}</td></tr>` : ""].join("");
      const body = `<!doctype html><meta charset="utf-8"><title>Tax invoice ${h(v.no)}</title><style>body{font:15px Arial,sans-serif;color:#000;max-width:700px;margin:40px auto;padding:0 20px}h1{font-size:20px;margin:0 0 4px}table{border-collapse:collapse;width:100%;margin-top:14px}td{border:1px solid #999;padding:8px 10px}td:first-child{background:#f6f6f6}.r{text-align:right;width:170px}.h td:first-child{width:180px;font-weight:bold}.n{margin-top:18px;font-size:12px;color:#333}</style>
<h1>Tax invoice ${h(v.no)}</h1><div>The entry as booked in Tally: ${h(v.company)} · voucher type ${h(v.type)}</div>
<table class="h"><tr><td>Invoice no.</td><td>${h(v.no)}</td></tr><tr><td>Date</td><td>${date}</td></tr><tr><td>Billed to</td><td>${h(v.partyName)}</td></tr>${v.place ? `<tr><td>Place of supply</td><td>${h(v.place)}</td></tr>` : ""}${v.narration ? `<tr><td>Narration</td><td>${h(v.narration)}</td></tr>` : ""}</table>
<table><tr><td><b>Ledger</b></td><td class="r"><b>Amount</b></td></tr>${rows}<tr><td><b>Total</b></td><td class="r"><b>${inr(v.total)}</b></td></tr></table>
<div class="n">Made by the app from the Tally export: a copy of the Tally entry, not a printed tax invoice. Tally holds no item lines for this voucher.</div>`;
      const file = `C:/AshokaRolls/data/attachments/tally-invoices/inv-${i.id}.html`; fs.writeFileSync(file, body);
      undo.push({ id: i.id, gst: i.gst, interstate: i.interstate, pdf_url: i.pdf_url });
      let ln = 0; for (const e of v.sales) await tx.query("INSERT INTO invoice_lines (invoice_id, line_no, description, qty, rate, per) VALUES ($1,$2,$3,1,$4,'Nos')", [i.id, ++ln, e.name, e.amount]);
      await tx.query("UPDATE invoices SET gst_pct=$2, interstate=$3, pdf_url=COALESCE(pdf_url,$4) WHERE id=$1", [i.id, pct, v.igst, file.replace(/\//g, "\\")]);
      const w = workOf(v); if (w) { const o = (await tx.query("SELECT e.id, e.enquiry_type FROM invoices i JOIN enquiries e ON e.id=i.enquiry_id WHERE i.id=$1 AND e.source IN ('Tally','Invoice (Credflow)')", [i.id])).rows[0]; if (o && o.enquiry_type !== w) { undo[undo.length - 1].enq = { id: o.id, type: o.enquiry_type }; await tx.query("UPDATE enquiries SET enquiry_type=$2, jobwork_types=CASE WHEN $2='new_roll' THEN NULL ELSE jobwork_types END WHERE id=$1", [o.id, w]);} } else { const o2 = (await tx.query("SELECT e.id FROM invoices i JOIN enquiries e ON e.id=i.enquiry_id WHERE i.id=$1 AND e.source IN ('Tally','Invoice (Credflow)') AND e.work_known", [i.id])).rows[0]; if (o2) { undo[undo.length - 1].unknown = o2.id; await tx.query("UPDATE enquiries SET work_known=false WHERE id=$1", [o2.id]); } } 
    }
  });
  fs.writeFileSync("C:/AshokaRolls/data/undo-tally-invoices-2026-11-11.json", JSON.stringify(undo));
  console.log("DONE: invoices filled from Tally:", undo.length);
  process.exit(0);
})();
