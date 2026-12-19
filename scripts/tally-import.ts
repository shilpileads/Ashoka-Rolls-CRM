// Loads one Tally export (a folder under data/tally-sync) into the app, safely repeatable.
//   npx tsx scripts/tally-import.ts AHM-CURRENT          -> dry run: counts only
//   npx tsx scripts/tally-import.ts AHM-CURRENT --apply  -> writes
// Only ever READS the export files. Nothing is sent back to Tally.
import fs from "node:fs";
import path from "node:path";
import { getDb } from "../src/lib/db";
import { normName } from "../src/lib/ingest/billing";
import { score, compact } from "../src/lib/tally";

const src = process.argv[2]; const apply = process.argv.includes("--apply");
if (!src) throw new Error("usage: tally-import.ts <folder name under data/tally-sync> [--apply]");
const dir = path.resolve(process.cwd(), "..", "data", "tally-sync", src);
const unit = /ghaz/i.test(src) ? "Ghaziabad" : "Ahmedabad";
const era = /old/i.test(src) ? "old" : "current";

const readX = (f: string) => { const b = fs.readFileSync(path.join(dir, f)); const t = b[0] === 0xff && b[1] === 0xfe ? b.toString("utf16le") : b.toString("utf8"); return t.replace(/&#\d+;/g, " ").replace(/&amp;/g, "&").replace(/&quot;/g, '"').replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&apos;/g, "'"); };
const files = fs.readdirSync(dir);
const ledgerFile = files.find((f) => /__ledgers\.xml$/.test(f))!, billFile = files.find((f) => /__bills_receivable\.xml$/.test(f));
const vFiles = files.filter((f) => /__vouchers_FY/.test(f));
const tag = (x: string, t: string) => { const m = new RegExp(`<${t}(?:\\s[^>]*)?>([\\s\\S]*?)</${t}>`).exec(x); return m ? m[1].trim() : ""; };
const num = (s: string) => { const n = parseFloat(s.replace(/[^0-9.\-]/g, "")); return Number.isFinite(n) ? n : 0; };
const iso = (d: string) => (/^\d{8}$/.test(d) ? `${d.slice(0, 4)}-${d.slice(4, 6)}-${d.slice(6, 8)}` : null);

interface V { guid: string; type: string; no: string; date: string | null; party: string; amount: number; ref: string; narr: string; gstin: string; allocs: { ref: string; amt: number }[]; items: string[] }
(async () => {
  const db = await getDb();
  await db.query("ALTER TABLE invoices ADD COLUMN IF NOT EXISTS tally_guid text");
  await db.query("ALTER TABLE invoices ADD COLUMN IF NOT EXISTS tally_source text");
  await db.query("ALTER TABLE payments ADD COLUMN IF NOT EXISTS tally_guid text");
  await db.query("ALTER TABLE payments ADD COLUMN IF NOT EXISTS tally_source text");
  await db.query("CREATE INDEX IF NOT EXISTS invoices_tg ON invoices(tally_guid)");
  await db.query("CREATE INDEX IF NOT EXISTS payments_tg ON payments(tally_guid)");

  // ---- vouchers, once per GUID (the exporter repeats the same data for every year file)
  const vmap = new Map<string, V>();
  for (const f of vFiles) {
    const t = readX(f);
    for (const m of t.matchAll(/<VOUCHER[\s>][\s\S]*?<\/VOUCHER>/g)) {
      const x = m[0];
      const guid = tag(x, "GUID"); if (!guid || vmap.has(guid)) continue;
      if (/<ISCANCELLED[^>]*>Yes/.test(x) || /<ISOPTIONAL[^>]*>Yes/.test(x) || /<ISDELETED[^>]*>Yes/.test(x)) continue;
      const allocs = [...x.matchAll(/<BILLALLOCATIONS\.LIST>[\s\S]*?<\/BILLALLOCATIONS\.LIST>/g)].map((b) => ({ ref: tag(b[0], "NAME"), amt: Math.abs(num(tag(b[0], "AMOUNT"))), t: tag(b[0], "BILLTYPE") })).filter((a) => a.ref && /agst|against/i.test((a as unknown as { t: string }).t));
      const items = [...x.matchAll(/<STOCKITEMNAME[^>]*>([^<]+)</g)].map((i) => i[1].trim());
      vmap.set(guid, { guid, type: tag(x, "VOUCHERTYPENAME"), no: tag(x, "VOUCHERNUMBER"), date: iso(tag(x, "DATE")), party: tag(x, "PARTYLEDGERNAME"), amount: Math.abs(num(/<AMOUNT[^>]*>([^<]*)</.exec(x)?.[1] ?? "0")), ref: tag(x, "REFERENCE"), narr: tag(x, "NARRATION"), gstin: tag(x, "PARTYGSTIN"), allocs, items });
    }
  }
  const all = [...vmap.values()];
  const sales = all.filter((v) => /^sale/i.test(v.type) && v.party && v.amount > 0);
  const receipts = all.filter((v) => /^receipt/i.test(v.type) && v.party);
  console.log(`${src} (${unit}, ${era}): vouchers ${all.length} unique; sales invoices ${sales.length}; receipts ${receipts.length}`);

  // ---- parties
  const lt = readX(ledgerFile);
  const parties = [...lt.matchAll(/<LEDGER\s[^>]*NAME="([^"]+)"[\s\S]*?<\/LEDGER>/g)].map((m) => ({ name: m[1].replace(/&amp;/g, "&").trim(), parent: tag(m[0], "PARENT"), addr: [...m[0].matchAll(/<ADDRESS[^>]*>([^<]*)</g)].map((a) => a[1]).join(", "), pin: tag(m[0], "PINCODE"), state: tag(m[0], "STATENAME"), email: tag(m[0], "EMAIL"), gstin: tag(m[0], "PARTYGSTIN") || tag(m[0], "GSTIN") }))
    .filter((p) => (/^sundry debtors|^export/i.test(p.parent) || sales.some((v) => v.party === p.name)) && !/ashoka (rolls|rubber)/i.test(p.name)); // the company's own other-unit ledgers are not customers
  const clients = (await db.query<{ id: number; name: string; tally_name: string | null; gst_no: string | null; in_tally: boolean; hidden: boolean }>("SELECT id, name, tally_name, gst_no, in_tally, hidden FROM clients")).rows;
  const byKey = new Map<string, number>(); const byGst = new Map<string, number>();
  for (const c of clients) { if (c.hidden) continue; byKey.set(normName(c.name), c.id); if (c.tally_name) byKey.set(normName(c.tally_name), c.id); if (c.gst_no) byGst.set(c.gst_no.trim().toUpperCase(), c.id); }
  const gstOfParty = new Map<string, string>(); for (const v of sales) if (v.gstin) gstOfParty.set(v.party, v.gstin.toUpperCase());
  const stat = { gst: 0, name: 0, strong: 0, created: 0, possible: 0 }; const map = new Map<string, number>(); const possible: string[] = []; const toCreate: ((typeof parties)[number] & { bestId?: number; bestS?: number })[] = [];
  for (const p of parties) {
    const g = (p.gstin || gstOfParty.get(p.name) || "").toUpperCase(); const k = normName(p.name);
    let id = (g && byGst.get(g)) || byKey.get(k) || 0;
    if (id) { if (g && byGst.get(g) === id) stat.gst++; else stat.name++; map.set(p.name, id); continue; }
    let best: { id: number; s: number; grade: string; n: string } | null = null;
    for (const c of clients) { if (c.hidden) continue; const r = score(k, normName(c.name)); if ((r.grade === "strong" || r.grade === "possible") && (!best || r.s > best.s)) best = { id: c.id, s: r.s, grade: r.grade, n: c.name }; }
    if (best && best.grade === "strong" && compact(k) === compact(normName(best.n))) { stat.strong++; map.set(p.name, best.id); continue; }
    if (best) { stat.possible++; possible.push(`${p.name} ~ ${best.n} (${best.s.toFixed(2)})`); }
    stat.created++; toCreate.push({ ...p, bestId: best?.id, bestS: best?.s });
  }
  console.log(`parties ${parties.length}: matched by GST ${stat.gst}, by name ${stat.name}, new companies ${stat.created} (of which ${stat.possible} resemble an existing one)`);
  fs.writeFileSync(path.join(dir, "_possible-matches.txt"), possible.join("\n"));
  if (!apply) { console.log("dry run only. possible matches written to _possible-matches.txt"); process.exit(0); }

  // ---- create the new companies, link possible matches as suggestions
  for (const p of toCreate) {
    const g = (p.gstin || gstOfParty.get(p.name) || "").toUpperCase() || null;
    const ex = (await db.query<{ id: number }>("SELECT id FROM clients WHERE lower(name)=lower($1)", [p.name])).rows[0];
    let id = ex?.id;
    if (!id) id = (await db.query<{ id: number }>(
      `INSERT INTO clients (name, serviced_from, market_type, customer_type, in_tally, tally_name, tally_units, tally_match, gst_no, address)
       VALUES ($1,$2,$3,'Existing Customer',true,$1,$2,'created',$4,$5) RETURNING id`, [p.name, unit, /^export/i.test(p.parent) ? "Export" : "Domestic", g, p.addr || null])).rows[0].id;
    else await db.query("UPDATE clients SET in_tally=true, tally_name=COALESCE(tally_name,$2), tally_units=COALESCE(tally_units,$3), tally_match=COALESCE(tally_match,'exact') WHERE id=$1", [id, p.name, unit]);
    map.set(p.name, id);
    if (p.bestId && p.bestId !== id) await db.query("INSERT INTO tally_suggestions (tally_client_id, candidate_client_id, score) VALUES ($1,$2,$3) ON CONFLICT (tally_client_id, candidate_client_id) DO NOTHING", [id, p.bestId, p.bestS ?? 0.5]);
  }
  // matched parties become Tally clients
  for (const [name, id] of map) await db.query("UPDATE clients SET in_tally=true, tally_name=COALESCE(tally_name,$2), tally_units=COALESCE(tally_units,$3), tally_match=COALESCE(tally_match,'exact') WHERE id=$1", [id, name, unit]);

  // ---- invoices
  const inv = { existing: 0, created: 0, noParty: 0 }; const invByNo = new Map<string, number>();
  const stubFor = new Map<number, number>();
  const stub = async (clientId: number, date: string | null) => {
    if (stubFor.has(clientId)) return stubFor.get(clientId)!;
    const ex = (await db.query<{ id: number }>("SELECT id FROM enquiries WHERE client_id=$1 AND source='Tally' AND duplicate_of IS NULL LIMIT 1", [clientId])).rows[0];
    if (ex) { stubFor.set(clientId, ex.id); return ex.id; }
    const e = (await db.query<{ id: number }>(
      `INSERT INTO enquiries (enquiry_no, client_id, enquiry_date, enquiry_type, stage, status, source, no_enquiry_on_file, remarks) VALUES ($1,$2,COALESCE($3::date, current_date),'jobwork','invoiced','won','Tally',true,'Billed in Tally; the request itself is not on file') RETURNING id`, [`TLY/${clientId}`, clientId, date])).rows[0];
    stubFor.set(clientId, e.id); return e.id;
  };
  const exInv = (await db.query<{ id: number; invoice_no: string; client_id: number; tally_guid: string | null }>("SELECT i.id, i.invoice_no, e.client_id, i.tally_guid FROM invoices i JOIN enquiries e ON e.id=i.enquiry_id")).rows;
  const guidDone = new Set(exInv.filter((x) => x.tally_guid).map((x) => x.tally_guid!));
  const normNo = (s: string) => s.toUpperCase().replace(/[^A-Z0-9]/g, "");
  for (const x of exInv) if (!x.tally_guid) invByNo.set(`${x.client_id}|${normNo(x.invoice_no ?? "")}`, x.id);
  const invIdByNo = new Map<string, number>();
  for (const v of sales) {
    if (guidDone.has(v.guid)) continue;
    const cid = map.get(v.party); if (!cid) { inv.noParty++; continue; }
    const key = `${cid}|${normNo(v.no)}`; const ex = invByNo.get(key);
    if (ex) { await db.query("UPDATE invoices SET tally_guid=$1, tally_source=$2, amount=COALESCE(amount,$3) WHERE id=$4", [v.guid, src, v.amount, ex]); inv.existing++; invIdByNo.set(key, ex); continue; }
    // link to an enquiry whose PO number appears in the reference or narration, else to the company's "billed in Tally" holder
    const hay = `${v.ref} ${v.narr}`.toUpperCase();
    const pos = (await db.query<{ enquiry_id: number; po_no: string }>("SELECT p.enquiry_id, p.po_no FROM purchase_orders p JOIN enquiries e ON e.id=p.enquiry_id WHERE e.client_id=$1 AND e.duplicate_of IS NULL AND p.po_no IS NOT NULL AND length(p.po_no)>=4", [cid])).rows;
    const hit = pos.find((p) => hay.includes(p.po_no.toUpperCase()));
    const eid = hit ? hit.enquiry_id : await stub(cid, v.date);
    const r = (await db.query<{ id: number }>("INSERT INTO invoices (enquiry_id, invoice_no, invoice_date, amount, tally_guid, tally_source) VALUES ($1,$2,$3,$4,$5,$6) RETURNING id", [eid, v.no, v.date, v.amount, v.guid, src])).rows[0];
    invByNo.set(key, r.id); invIdByNo.set(key, r.id); inv.created++;
    await db.query("UPDATE enquiries SET stage=CASE WHEN stage IN ('enquiry','quoted','revised','po','pi') THEN 'invoiced' ELSE stage END, status='won' WHERE id=$1 AND stage<>'paid'", [eid]);
  }
  console.log(`invoices: matched to existing ${inv.existing}, created ${inv.created}, skipped (no company) ${inv.noParty}`);

  // ---- receipts -> payments, linked to invoices through the bill references they settle
  const pay = { created: 0, linked: 0, skipped: 0 };
  const guidPaid = new Set((await db.query<{ tally_guid: string }>("SELECT tally_guid FROM payments WHERE tally_guid IS NOT NULL")).rows.map((r) => r.tally_guid));
  for (const v of receipts) {
    if (guidPaid.has(v.guid)) continue;
    const cid = map.get(v.party); if (!cid) { pay.skipped++; continue; }
    const parts = v.allocs.length ? v.allocs : [{ ref: "", amt: v.amount }];
    for (let i = 0; i < parts.length; i++) {
      const a = parts[i]; const iid = a.ref ? invByNo.get(`${cid}|${normNo(a.ref)}`) : undefined;
      const eid = iid ? (await db.query<{ enquiry_id: number }>("SELECT enquiry_id FROM invoices WHERE id=$1", [iid])).rows[0]?.enquiry_id : await stub(cid, v.date);
      if (!eid) { pay.skipped++; continue; }
      await db.query("INSERT INTO payments (enquiry_id, invoice_id, paid_on, amount, mode, reference, tally_guid, tally_source) VALUES ($1,$2,$3,$4,'Tally receipt',$5,$6,$7)", [eid, iid ?? null, v.date, a.amt || v.amount, v.no, i === 0 ? v.guid : `${v.guid}#${i}`, src]);
      pay.created++; if (iid) pay.linked++;
    }
  }
  console.log(`payments: created ${pay.created} (linked to an invoice ${pay.linked}), skipped ${pay.skipped}`);

  // ---- outstanding receivables as of today, per company
  if (billFile) {
    const bt = readX(billFile); const by = new Map<number, number>(); let n = 0;
    for (const m of bt.matchAll(/<BILLFIXED>[\s\S]*?<\/BILLFIXED>\s*<BILLCL>([^<]*)<\/BILLCL>/g)) {
      const party = tag(m[0], "BILLPARTY"); const cid = map.get(party); if (!cid) continue;
      by.set(cid, (by.get(cid) ?? 0) + Math.abs(num(m[1]))); n++;
    }
    const today = new Date().toISOString().slice(0, 10);
    for (const [cid, bal] of by) await db.query("INSERT INTO receivables (client_id, as_of, balance_due) VALUES ($1,$2,$3) ON CONFLICT (client_id, as_of) DO UPDATE SET balance_due = receivables.balance_due + EXCLUDED.balance_due", [cid, today, bal]);
    console.log(`outstanding: ${n} open bills across ${by.size} companies`);
  }
  console.log("DONE");
  process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });
