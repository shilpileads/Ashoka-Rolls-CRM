// Takes the Tally rows that are NOT customer sales out of the app: stock transfers between our own units, sales of fixed assets, freight / packing / insurance / consultation / bank-charge vouchers, and anything billed to our own companies.
// They go to the Bin (the app's own way: hidden from the tracker and every total, restorable from the Bin page). A row is only binned when the non-customer invoice is ALL it holds (nothing else is on it).
// Dry run by default; APPLY=1 writes. Undo: data/undo-bin-non-customer-2026-11-11.json (or restore from the Bin page). Stop the app first.
// @ts-nocheck
import fs from "fs";
import path from "path";
import { getDb } from "../src/lib/db";
const FILES = ["AHM-CURRENT-FULL", "AHM-OLD-FULL", "GHAZIABAD"];
const clean = (s: string) => String(s ?? "").replace(/&amp;/g, "&").replace(/&#\d+;/g, " ").replace(/\s+/g, " ").trim();
const JOB = /job\s*work/i, GOODS = /^(sales?|sales interstate.*|mtt sale|export sales?|.*deemed exports.*)$/i;
const NOT_SALE = /(stock transfer|fixed assets|freight|packing|insur|consultation|bank charges)/i, OWN = /ashoka\s*(rolls|rubber)/i;
(async () => {
  const db = await getDb(); const q = async (s: string, p: any[] = []) => (await db.query(s, p)).rows;
  const nonSale = new Map<string, string>(); // voucher GUID -> why
  for (const dir of FILES) {
    const folder = path.join("C:/AshokaRolls/data/tally-sync", dir);
    const f = fs.readdirSync(folder).find((x) => /vouchers_FY_ALL\.xml$/.test(x)); if (!f) continue;
    for (const m of fs.readFileSync(path.join(folder, f), "utf8").matchAll(/<VOUCHER\b[\s\S]*?<\/VOUCHER>/g)) {
      const v = m[0]; if (!/sale/i.test(v.match(/<VOUCHERTYPENAME>([^<]*)/)?.[1] ?? "")) continue;
      const guid = v.match(/<GUID[^>]*>([^<]*)/)?.[1]; if (!guid) continue;
      const seen = new Set<string>(); const sales: string[] = []; let party = "";
      for (const e of v.matchAll(/<(ALLLEDGERENTRIES|LEDGERENTRIES)\.LIST>([\s\S]*?)<\/\1\.LIST>/g)) {
        const name = clean(e[2].match(/<LEDGERNAME[^>]*>([^<]*)/)?.[1] ?? ""); const amt = parseFloat(e[2].match(/<AMOUNT[^>]*>([^<]*)/)?.[1] ?? "0"); const pos = /<ISDEEMEDPOSITIVE[^>]*>Yes/.test(e[2]);
        if (!name || !amt || seen.has(name + amt)) continue; seen.add(name + amt);
        if (pos && amt < 0) party = party || name; else if (!pos && amt > 0 && !/(^|\W)(c?gst|sgst|igst|utgst|tcs|tds|cess)(\W|$)/i.test(name) && !/round/i.test(name)) sales.push(name);
      }
      const customer = sales.some((n) => JOB.test(n) || GOODS.test(n.trim()));
      if (customer) continue;
      const why = OWN.test(party) ? `billed to our own company (${party})` : sales.some((n) => OWN.test(n)) ? `transfer to our own unit (${sales.find((n) => OWN.test(n))})` : sales.some((n) => NOT_SALE.test(n)) ? `not a sale of rolls or job work (${sales.find((n) => NOT_SALE.test(n))})` : null;
      if (why) nonSale.set(guid, why);
    }
  }
  console.log("Tally sale vouchers that are not customer sales:", nonSale.size);
  const inv = await q(`SELECT i.id, i.invoice_no, i.tally_guid g, i.enquiry_id, e.source, (SELECT count(*) FROM invoices x WHERE x.enquiry_id=e.id)::int n_inv,
      (SELECT count(*) FROM quotes x WHERE x.enquiry_id=e.id AND NOT x.is_test) + (SELECT count(*) FROM purchase_orders x WHERE x.enquiry_id=e.id) + (SELECT count(*) FROM proforma_invoices x WHERE x.enquiry_id=e.id) + (SELECT count(*) FROM emails x WHERE x.enquiry_id=e.id) n_other,
      (SELECT count(*) FROM payments x WHERE x.enquiry_id=e.id)::int n_pay
    FROM invoices i JOIN enquiries e ON e.id=i.enquiry_id WHERE i.tally_guid IS NOT NULL AND e.duplicate_of IS NULL`);
  const hit = inv.filter((i) => nonSale.has(i.g));
  const byWhy: Record<string, number> = {}; for (const i of hit) { const k = nonSale.get(i.g)!.replace(/\(.*\)/, "").trim(); byWhy[k] = (byWhy[k] ?? 0) + 1; }
  const safe = hit.filter((i) => ["Tally", "Invoice (Credflow)"].includes(i.source) && i.n_inv === 1 && i.n_other === 0 && i.n_pay === 0);
  console.log(`invoices that are not customer sales: ${hit.length} ${JSON.stringify(byWhy)}; their rows hold nothing else and can be binned: ${safe.length}; left alone (the row also holds something else): ${hit.length - safe.length}`);
  if (process.env.APPLY !== "1") { console.log("DRY RUN - nothing written"); process.exit(0); }
  const undo: number[] = [];
  await db.transaction(async (tx) => { for (const i of safe) { await tx.query("UPDATE enquiries SET duplicate_of=id, binned_at=now(), remarks=COALESCE(remarks,'') || ' [Binned: ' || $2 || ']' WHERE id=$1 AND duplicate_of IS NULL", [i.enquiry_id, nonSale.get(i.g)]); undo.push(i.enquiry_id); } });
  fs.writeFileSync("C:/AshokaRolls/data/undo-bin-non-customer-2026-11-11.json", JSON.stringify(undo));
  console.log("DONE: binned", undo.length, "rows");
  process.exit(0);
})();
