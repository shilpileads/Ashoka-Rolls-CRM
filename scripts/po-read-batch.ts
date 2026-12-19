// Read-only on the database (run it on a COPY): reads every PO file that is missing its number/value/lines, and the PO file of every enquiry whose mail
// brought a PO the app never recorded. Writes one JSON line per file to the output path. Resumable.
//   PGDATA_DIR=<copy> npx tsx --env-file=.env.local scripts/po-read-batch.ts <out.jsonl> [limit]
import fs from "node:fs";
import path from "node:path";
import { query } from "@/lib/db";
import { readPo } from "@/lib/poMatch";
import { safeAttachmentPath } from "@/lib/files";
const LIVE = "e.duplicate_of IS NULL AND e.binned_at IS NULL";
const fileOf = (p: string | null) => { if (!p) return null; let x = p; if (/^file:\/\//i.test(x)) x = decodeURIComponent(x.replace(/^file:\/+/i, "")); const s = safeAttachmentPath(x); return s && fs.existsSync(s) && fs.statSync(s).isFile() ? s : null; };
async function main() {
  const out = process.argv[2], limit = parseInt(process.argv[3] ?? "100000", 10);
  const done = new Set<string>(fs.existsSync(out) ? fs.readFileSync(out, "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l).key) : []);
  const items: { key: string; kind: "po" | "mail"; poId?: number; enquiryId: number; clientId: number; file: string }[] = [];
  for (const r of await query<any>(`SELECT p.id, p.enquiry_id, e.client_id, p.pdf_url FROM purchase_orders p JOIN enquiries e ON e.id=p.enquiry_id WHERE ${LIVE}
      AND (coalesce(p.po_no,'')='' OR p.value IS NULL OR NOT EXISTS (SELECT 1 FROM po_lines l WHERE l.po_id=p.id)) ORDER BY p.id`)) {
    const f = fileOf(r.pdf_url); if (f) items.push({ key: "po" + r.id, kind: "po", poId: r.id, enquiryId: r.enquiry_id, clientId: r.client_id, file: f });
  }
  const mails = await query<any>(`SELECT DISTINCT ON (e.id) e.id AS enquiry_id, e.client_id, x.saved_path FROM emails m JOIN enquiries e ON e.id=m.enquiry_id JOIN email_attachments x ON x.email_key=m.gmail_msg_id
      WHERE ${LIVE} AND m.direction='in' AND lower(m.classification)='po' AND x.saved_path IS NOT NULL AND x.filename ~* '\\.(pdf|jpe?g|png|docx?|xlsx?)$' AND coalesce(x.kind,'')<>'drawing'
      AND NOT EXISTS (SELECT 1 FROM purchase_orders p WHERE p.enquiry_id=e.id) ORDER BY e.id, (x.filename ~* '\\.pdf$') DESC, m.sent_at DESC`);
  for (const r of mails) { const f = fileOf(r.saved_path); if (f) items.push({ key: "mail" + r.enquiry_id, kind: "mail", enquiryId: r.enquiry_id, clientId: r.client_id, file: f }); }
  const todo = items.filter((i) => !done.has(i.key)).slice(0, limit);
  console.log(`to read: ${todo.length} (already done ${done.size})`);
  let n = 0, next = 0;
  async function worker() {
    while (next < todo.length) {
      const it = todo[next++];
      try {
        const name = path.basename(it.file).replace(/^[0-9a-f]{8}_/, "");
        const r = await readPo(name, fs.readFileSync(it.file), it.clientId);
        fs.appendFileSync(out, JSON.stringify({ ...it, read: { poNo: r.poNo, date: r.date, value: r.value, gstPct: r.gstPct, lines: r.lines, billName: r.billName, extra: r.extra, notes: r.notes, readWith: r.readWith, quoteRef: r.quoteRef, warnings: r.warnings, company: r.company } }) + "\n");
      } catch (e) { fs.appendFileSync(out, JSON.stringify({ ...it, error: String((e as Error).message).slice(0, 200) }) + "\n"); }
      if (++n % 10 === 0) console.log(`${n}/${todo.length}`);
    }
  }
  await Promise.all([worker(), worker(), worker()]);
  console.log("finished", n);
}
main().then(() => process.exit(0)).catch((e) => { console.log("ERR", String(e.message).slice(0, 300)); process.exit(1); });
