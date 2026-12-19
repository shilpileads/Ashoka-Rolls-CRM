// Brings the loaded data to its final shape. Safe to run again; everything it removes is saved in data/finalize-undo.json.
//   1. email-derived invoices that are really a Tally invoice (same number) are folded into the Tally one
//   2. signature logos and drawings that were mistaken for a PO / PI / invoice are removed
//   3. every Tally invoice gets paid / open from Tally's own outstanding-bills list, and enquiries follow
import fs from "node:fs";
import path from "node:path";
import { getDb } from "../src/lib/db";
import { normName } from "../src/lib/ingest/billing";

const norm = (s: string) => s.toUpperCase().replace(/[^A-Z0-9]/g, "");
const GENERIC = /(^|[\\/_ -])(image\d*|img[-_ ]?\d*|outlook[-_a-z0-9]*|logo|signature|untitled|attachment|unnamed|scan\d*)\.(png|jpe?g|gif|bmp|webp)$/i;
const DRAWING = /\.(dwg|dxf)$/i;
const isJunkFile = (u: string | null) => !!u && (GENERIC.test(u) || DRAWING.test(u));
const readX = (f: string) => { const b = fs.readFileSync(f); return (b[0] === 0xff && b[1] === 0xfe ? b.toString("utf16le") : b.toString("utf8")).replace(/&amp;/g, "&"); };
const tag = (x: string, t: string) => { const m = new RegExp(`<${t}(?:\\s[^>]*)?>([\\s\\S]*?)</${t}>`).exec(x); return m ? m[1].trim() : ""; };

(async () => {
  const db = await getDb(); const undo: Record<string, unknown[]> = { invoices: [], pis: [], pos: [] };
  await db.query("ALTER TABLE invoices ADD COLUMN IF NOT EXISTS settled boolean");
  await db.query("ALTER TABLE invoices ADD COLUMN IF NOT EXISTS open_amount double precision");

  // ---- 1. email invoices that are a Tally invoice under the same number
  const tally = (await db.query<{ id: number; invoice_no: string; client_id: number; pdf_url: string | null }>(
    "SELECT i.id, i.invoice_no, e.client_id, i.pdf_url FROM invoices i JOIN enquiries e ON e.id=i.enquiry_id WHERE i.tally_guid IS NOT NULL")).rows;
  const tmap = new Map<string, (typeof tally)[number]>(); for (const t of tally) tmap.set(`${t.client_id}|${norm(t.invoice_no)}`, t);
  const mails = (await db.query<{ id: number; invoice_no: string | null; client_id: number; pdf_url: string | null }>(
    "SELECT i.id, i.invoice_no, e.client_id, i.pdf_url FROM invoices i JOIN enquiries e ON e.id=i.enquiry_id WHERE i.tally_guid IS NULL AND i.source IS DISTINCT FROM 'app'")).rows;
  let folded = 0, junkInv = 0;
  for (const m of mails) {
    const toks = (m.invoice_no ?? "").split(/[,;]+/).map((x) => x.trim()).filter(Boolean);
    const hits = toks.map((t) => tmap.get(`${m.client_id}|${norm(t)}`)).filter(Boolean) as (typeof tally)[number][];
    if (toks.length && hits.length === toks.length) {
      if (m.pdf_url && !hits[0].pdf_url && !isJunkFile(m.pdf_url)) await db.query("UPDATE invoices SET pdf_url=$2 WHERE id=$1", [hits[0].id, m.pdf_url]);
      undo.invoices.push((await db.query("SELECT * FROM invoices WHERE id=$1", [m.id])).rows[0]);
      await db.query("DELETE FROM invoices WHERE id=$1", [m.id]); folded++; continue;
    }
    if (!m.invoice_no && isJunkFile(m.pdf_url)) { undo.invoices.push((await db.query("SELECT * FROM invoices WHERE id=$1", [m.id])).rows[0]); await db.query("DELETE FROM invoices WHERE id=$1", [m.id]); junkInv++; }
  }
  console.log(`email invoices folded into their Tally invoice: ${folded}; junk invoice rows removed: ${junkInv}`);

  // ---- 2. mistaken PIs and POs
  const pis = (await db.query<{ id: number; pi_no: string | null; pdf_url: string | null }>("SELECT id, pi_no, pdf_url FROM proforma_invoices WHERE source IS DISTINCT FROM 'app'")).rows;
  let junkPi = 0; for (const p of pis) if (!p.pi_no && isJunkFile(p.pdf_url)) { undo.pis.push((await db.query("SELECT * FROM proforma_invoices WHERE id=$1", [p.id])).rows[0]); await db.query("DELETE FROM proforma_invoices WHERE id=$1", [p.id]); junkPi++; }
  const pos = (await db.query<{ id: number; po_no: string | null; pdf_url: string | null }>("SELECT id, po_no, pdf_url FROM purchase_orders")).rows;
  let junkPo = 0; for (const p of pos) if (!p.po_no && isJunkFile(p.pdf_url)) { undo.pos.push((await db.query("SELECT * FROM purchase_orders WHERE id=$1", [p.id])).rows[0]); await db.query("DELETE FROM purchase_orders WHERE id=$1", [p.id]); junkPo++; }
  console.log(`junk PIs removed: ${junkPi}; junk POs removed: ${junkPo}`);
  fs.writeFileSync("../data/finalize-undo.json", JSON.stringify(undo));

  // ---- 3. paid / open from Tally's outstanding-bills lists
  const clients = (await db.query<{ id: number; name: string; tally_name: string | null }>("SELECT id, name, tally_name FROM clients")).rows;
  const byKey = new Map<string, number>(); for (const c of clients) { byKey.set(normName(c.name), c.id); if (c.tally_name) byKey.set(normName(c.tally_name), c.id); }
  const SETS: { folder: string; like: string }[] = [{ folder: "AHM-CURRENT-FULL", like: "AHM-CURRENT%" }, { folder: "AHM-OLD-FULL", like: "AHM-OLD%" }, { folder: "GHAZIABAD", like: "GHAZIABAD" }];
  let settled = 0, open = 0;
  for (const s of SETS) {
    const dir = path.resolve(process.cwd(), "..", "data", "tally-sync", s.folder);
    const bf = fs.readdirSync(dir).find((f) => /__bills_receivable\.xml$/.test(f)); if (!bf) continue;
    const bt = readX(path.join(dir, bf)); const openMap = new Map<string, number>();
    for (const m of bt.matchAll(/<BILLFIXED>[\s\S]*?<\/BILLFIXED>\s*<BILLCL>([^<]*)<\/BILLCL>/g)) {
      const cid = byKey.get(normName(tag(m[0], "BILLPARTY"))); if (!cid) continue;
      openMap.set(`${cid}|${norm(tag(m[0], "BILLREF"))}`, Math.abs(parseFloat(m[1]) || 0));
    }
    const rows = (await db.query<{ id: number; invoice_no: string; client_id: number }>(
      "SELECT i.id, i.invoice_no, e.client_id FROM invoices i JOIN enquiries e ON e.id=i.enquiry_id WHERE i.tally_guid IS NOT NULL AND i.tally_source LIKE $1", [s.like])).rows;
    for (const r of rows) {
      const amt = openMap.get(`${r.client_id}|${norm(r.invoice_no)}`);
      if (amt !== undefined && amt > 0.5) { await db.query("UPDATE invoices SET settled=false, open_amount=$2 WHERE id=$1", [r.id, amt]); open++; }
      else { await db.query("UPDATE invoices SET settled=true, open_amount=0 WHERE id=$1", [r.id]); settled++; }
    }
  }
  console.log(`Tally invoices: paid ${settled}, still open ${open}`);

  // enquiries follow their invoices: all invoices settled -> paid, otherwise invoiced (lost and dormant ones are left alone)
  const st = await db.query<{ n: number }>(
    `WITH x AS (SELECT e.id, bool_and(COALESCE(i.settled, false)) AS allpaid FROM enquiries e JOIN invoices i ON i.enquiry_id=e.id WHERE e.duplicate_of IS NULL AND i.tally_guid IS NOT NULL GROUP BY e.id)
     UPDATE enquiries e SET stage=CASE WHEN x.allpaid THEN 'paid' ELSE 'invoiced' END, status='won' FROM x WHERE x.id=e.id AND e.status<>'lost' AND e.stage IS DISTINCT FROM CASE WHEN x.allpaid THEN 'paid' ELSE 'invoiced' END RETURNING e.id`);
  console.log(`enquiries moved to paid / invoiced: ${st.rowCount}`);
  process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });
