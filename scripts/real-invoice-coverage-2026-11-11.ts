// READ-ONLY. For every Tally customer invoice: is the real invoice PDF (mailed to the client) among the attachments of the mails linked to it? Writes data/real-invoice-pdf-map-2026-11-11.json, changes nothing in the app.
// @ts-nocheck
import fs from "fs";
import { getDb } from "../src/lib/db";
const norm = (s: string) => String(s ?? "").toLowerCase().replace(/[^a-z0-9]/g, "");
(async () => {
  const db = await getDb(); const q = async (s: string, p: any[] = []) => (await db.query(s, p)).rows;
  const audit = new Map<number, string[]>(); for (const r of JSON.parse(fs.readFileSync("C:/AshokaRolls/data/audit-invoice-to-mail-2026-11-11.json", "utf8"))) audit.set(r.id, r.mails.map((m) => m.k));
  const inv = await q(`SELECT i.id, i.invoice_no, i.invoice_date, i.amount, e.duplicate_of FROM invoices i JOIN enquiries e ON e.id=i.enquiry_id WHERE i.tally_guid IS NOT NULL`);
  const live = inv.filter((i) => !i.duplicate_of);
  console.log("Tally invoices in app:", inv.length, "| not binned:", live.length);
  const map: any[] = []; const byYear: Record<string, { all: number; pdf: number; mail: number }> = {};
  for (const i of live) {
    const y = String(i.invoice_date ?? "").slice(0, 4) || "?"; const b = (byYear[y] ||= { all: 0, pdf: 0, mail: 0 }); b.all++;
    const keys = audit.get(i.id) ?? []; if (keys.length) b.mail++; else continue;
    const atts = await q(`SELECT a.id, a.filename, a.saved_path, a.text_content FROM email_attachments a WHERE a.email_key = ANY($1::text[]) AND a.saved_path IS NOT NULL AND a.filename ~* '[.]pdf$'`, [keys]);
    const k = norm(i.invoice_no);
    const hit = atts.find((a) => norm(a.text_content).includes(k) && /invoice/i.test((a.text_content ?? "").slice(0, 1500) + a.filename));
    if (hit) { b.pdf++; map.push({ invoice: i.id, no: i.invoice_no, att: hit.id, file: hit.saved_path, name: hit.filename }); }
  }
  console.log("real invoice PDF found for", map.length, "of", live.length);
  console.log(JSON.stringify(byYear));
  fs.writeFileSync("C:/AshokaRolls/data/real-invoice-pdf-map-2026-11-11.json", JSON.stringify(map));
  process.exit(0);
})();
