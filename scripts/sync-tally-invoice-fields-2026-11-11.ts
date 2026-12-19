// Fills what the Tally import left empty, ONLY where it is empty (nothing is overwritten):
//  1. the real mailed invoice PDF (data/real-invoice-pdf-map-2026-11-11.json) becomes the invoice's pdf_url; the earlier "Tally entry" copy moves to tally_copy_url (so both stay reachable)
//  2. challan_ref  <- the Tally entry's REFERENCE field;  place_of_supply <- PLACEOFSUPPLY;  unit_id <- the Tally PC it came from (Ghaziabad / Ahmedabad)
// Dry run by default; APPLY=1 writes. Undo: data/undo-sync-tally-invoice-fields-2026-11-11.json. Stop the app first.
// @ts-nocheck
import fs from "fs";
import path from "path";
import { getDb } from "../src/lib/db";
const root = "C:/AshokaRolls/data/tally-sync";
const ATT = "c:\\ashokarolls\\data\\attachments\\";
const tag = (x: string, t: string) => { const m = new RegExp("<" + t + "(?:\\s[^>]*)?>([\\s\\S]*?)</" + t + ">").exec(x); return m ? m[1].trim() : ""; };
const clean = (s: string) => s.replace(/&#\d+;/g, " ").replace(/&amp;/g, "&").replace(/&quot;/g, '"').replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/\s+/g, " ").trim();
(async () => {
  const db = await getDb(); const q = async (s: string, p: any[] = []) => (await db.query(s, p)).rows;
  await db.query("ALTER TABLE invoices ADD COLUMN IF NOT EXISTS tally_copy_url text");
  const units = await q("SELECT id, code, name FROM units"); console.log("units:", JSON.stringify(units.map((u) => [u.id, u.code, u.name])));
  const uGzb = units.find((u) => /ghaz|gzb/i.test(u.code + " " + u.name))?.id ?? null, uAhm = units.find((u) => /ahm|ahe|kheda|gujarat/i.test(u.code + " " + u.name))?.id ?? null;
  console.log("unit ids: Ghaziabad", uGzb, "Ahmedabad", uAhm);
  const inv = await q("SELECT id, tally_guid, tally_source, pdf_url, challan_ref, place_of_supply, unit_id, tally_copy_url FROM invoices WHERE tally_guid IS NOT NULL");
  const byGuid = new Map(inv.map((i) => [i.tally_guid, i]));
  const pdfMap = JSON.parse(fs.readFileSync("C:/AshokaRolls/data/real-invoice-pdf-map-2026-11-11.json", "utf8"));
  const todo = new Map<number, any>(); const st = { pdf: 0, pdfBadPath: 0, challan: 0, pos: 0, unit: 0, copyMoved: 0 };
  for (const i of inv) if (i.pdf_url && /tally-invoices/i.test(i.pdf_url) && !i.tally_copy_url) { todo.set(i.id, { copy: i.pdf_url }); st.copyMoved++; }
  for (const m of pdfMap) {
    const i = inv.find((x) => x.id === m.invoice); if (!i) continue;
    if (!m.file || !m.file.toLowerCase().replace(/\//g, "\\").startsWith(ATT) || !fs.existsSync(m.file)) { st.pdfBadPath++; continue; }
    const t = todo.get(i.id) ?? {}; t.pdf = m.file; todo.set(i.id, t); st.pdf++;
  }
  for (const i of inv) { if (i.unit_id == null) { const u = /ghaz|gzb/i.test(i.tally_source ?? "") ? uGzb : uAhm; if (u) { const t = todo.get(i.id) ?? {}; t.unit = u; todo.set(i.id, t); st.unit++; } } }
  const seen = new Set<string>();
  for (const [loc, folder] of [["AHM", "AHM-CURRENT-FULL"], ["OLD", "AHM-OLD-FULL"], ["GZB", "GHAZIABAD"]]) {
    const dir = path.join(root, folder); const f = fs.readdirSync(dir).find((x) => /vouchers_FY_ALL\.xml$/.test(x))!;
    const t = fs.readFileSync(path.join(dir, f), "utf8");
    for (const m of t.matchAll(/<VOUCHER[\s>][\s\S]*?<\/VOUCHER>/g)) {
      const x = m[0]; const guid = tag(x, "GUID"); const i = byGuid.get(guid); if (!i || seen.has(guid)) continue; seen.add(guid);
      const ref = clean(tag(x, "REFERENCE")), pos = clean(tag(x, "PLACEOFSUPPLY"));
      const t2 = todo.get(i.id) ?? {};
      if (ref && !i.challan_ref) { t2.challan = ref; st.challan++; }
      if (pos && !i.place_of_supply) { t2.pos = pos; st.pos++; }
      if (Object.keys(t2).length) todo.set(i.id, t2);
    }
  }
  console.log("invoices from Tally:", inv.length, "| rows to touch:", todo.size);
  console.log(JSON.stringify(st));
  console.log("sample challan refs:", [...todo.values()].filter((t) => t.challan).slice(0, 8).map((t) => t.challan).join(" | "));
  if (process.env.APPLY !== "1") { console.log("DRY RUN - nothing written"); process.exit(0); }
  const undo: any[] = [];
  await db.transaction(async (tx) => {
    for (const [id, t] of todo) {
      const o = byGuid.size ? inv.find((x) => x.id === id) : null;
      undo.push({ id, pdf_url: o.pdf_url, challan_ref: o.challan_ref, place_of_supply: o.place_of_supply, unit_id: o.unit_id, tally_copy_url: o.tally_copy_url });
      await tx.query("UPDATE invoices SET tally_copy_url=COALESCE($2, tally_copy_url), pdf_url=COALESCE($3, pdf_url), challan_ref=COALESCE($4, challan_ref), place_of_supply=COALESCE($5, place_of_supply), unit_id=COALESCE($6, unit_id) WHERE id=$1", [id, t.copy ?? null, t.pdf ?? null, t.challan ?? null, t.pos ?? null, t.unit ?? null]);
    }
  });
  fs.writeFileSync("C:/AshokaRolls/data/undo-sync-tally-invoice-fields-2026-11-11.json", JSON.stringify(undo));
  console.log("DONE: rows updated", undo.length);
  process.exit(0);
})();
