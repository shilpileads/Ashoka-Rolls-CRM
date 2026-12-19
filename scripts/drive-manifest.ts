// Works out where every saved document should go in Google Drive. Read-only: it changes nothing in the app or in Drive.
//   Company / Financial year (2026-27) / Month (11 November) / Document type / "YYYY-MM-DD original name"
// Writes the list to the file given as the first argument (JSON) and prints counts.
import fs from "node:fs";
import path from "node:path";
import { query } from "@/lib/db";

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const TYPES: Record<string, string> = { enquiry: "01 Enquiries", quote: "03 Quotations", quotation: "03 Quotations", quote_pdf: "03 Quotations", pi: "04 PI", po: "05 PO and job work orders", challan: "06 Challans and receipts", receipt: "06 Challans and receipts", invoice: "07 Tax invoices", drawing: "08 Drawings", other: "10 Other" };
const norm = (u: string | null | undefined) => { if (!u) return ""; let p = u.replace(/^file:\/\/\//i, "").replace(/%20/g, " ").replace(/\\/g, "/"); return p; };
const key = (u: string) => u.toLowerCase();
const clean = (s: string) => s.replace(/[\\/:*?"<>|\u0000-\u001f]/g, "-").replace(/\s+/g, " ").trim();
const iso = (d: unknown): string | null => { if (!d) return null; const x = d instanceof Date ? d : new Date(String(d)); return Number.isNaN(x.getTime()) ? null : x.toISOString().slice(0, 10); };
const fy = (d: string) => { const y = +d.slice(0, 4), m = +d.slice(5, 7); const a = m >= 4 ? y : y - 1; return `${a}-${String((a + 1) % 100).padStart(2, "0")}`; };

// files filed as "other" are sorted by what their name says
const byName = (n: string) => /sales[ _-]*(bill|j[ _-]?\d|invoice)|tax[ _-]*invoice|\binvoice\b|\bbill\b|credit[ _-]*note/i.test(n) ? "invoice" : /proforma|\bPI[ _-]?\d/i.test(n) ? "pi" : /quotation|\boffer\b|\bquote\b|\bQ-\d/i.test(n) ? "quote" : /purchase[ _-]*order|\bP\.?O\.?\b[ _-]*\d|work[ _-]*order/i.test(n) ? "po" : /challan|\bDC[ _-]?\d/i.test(n) ? "challan" : /drawing|\.dwg|\.dxf|\bGA\b/i.test(n) ? "drawing" : "other";

interface Item { src: string; company: string; clientId: number; type: string; date: string; dateFrom: string; base: string; rec: string }

async function main() {
  const out = process.argv[2] ?? "manifest.json";
  const emailCols = (await query<{ column_name: string }>("SELECT column_name FROM information_schema.columns WHERE table_name='emails'")).map((c) => c.column_name);
  const mailDate = ["sent_at", "date", "received_at", "msg_date", "created_at"].find((c) => emailCols.includes(c)); const mailKey = ["gmail_msg_id", "msg_id", "message_id", "id"].find((c) => emailCols.includes(c));
  const mailMap = new Map<string, string>();
  if (mailDate && mailKey) for (const r of await query<{ k: string; d: unknown }>(`SELECT ${mailKey}::text AS k, ${mailDate} AS d FROM emails`)) { const d = iso(r.d); if (d) mailMap.set(r.k, d); }

  const live = "e.duplicate_of IS NULL AND e.binned_at IS NULL AND NOT c.hidden";
  // record dates from the papers that own a file
  const rec = new Map<string, { d: string | null; type: string; label: string }>();
  const put = (u: string | null, d: unknown, type: string, label: string) => { const p = norm(u); if (p) rec.set(key(p), { d: iso(d), type, label }); };
  for (const r of await query<{ u: string; d: unknown; n: string }>("SELECT pdf_url AS u, quote_date AS d, quote_no || CASE WHEN revision>0 THEN ' Rev '||revision ELSE '' END AS n FROM quotes WHERE pdf_url IS NOT NULL AND is_test IS NOT TRUE")) put(r.u, r.d, "quote", r.n);
  for (const r of await query<{ u: string; d: unknown; n: string }>("SELECT pdf_url AS u, pi_date AS d, COALESCE(pi_no,'') AS n FROM proforma_invoices WHERE pdf_url IS NOT NULL")) put(r.u, r.d, "pi", r.n);
  for (const r of await query<{ u: string; d: unknown; n: string }>("SELECT pdf_url AS u, po_date AS d, COALESCE(po_no,'') AS n FROM purchase_orders WHERE pdf_url IS NOT NULL")) put(r.u, r.d, "po", r.n);
  for (const r of await query<{ u: string; t: string; d: unknown; n: string }>("SELECT pdf_url AS u, tally_copy_url AS t, invoice_date AS d, COALESCE(invoice_no,'') AS n FROM invoices")) { put(r.u, r.d, "invoice", r.n); put(r.t, r.d, "invoice", r.n); }

  const items = new Map<string, Item>(); let missing = 0, noCompany = 0, skippedBin = 0;
  const add = (src: string, company: string, clientId: number, type: string, d: string | null, from: string, base: string, rid: string) => {
    const k = key(src); if (items.has(k)) return;
    if (!fs.existsSync(src)) { missing++; return; }
    items.set(k, { src, company, clientId, type, date: d!, dateFrom: from, base, rec: rid });
  };
  const fileDate = (src: string, created: unknown, enqDate: unknown): [string, string] => {
    const m = /attachments[\\/](\d{4})-(\d{2})[\\/]/.exec(src); if (m) return [`${m[1]}-${m[2]}-01`, "mail month"];
    const e = iso(enqDate); if (e) return [e, "enquiry date"]; return [iso(created) ?? "2026-01-01", "saved date"];
  };

  // 1. the document register
  const docs = await query<{ id: number; kind: string; name: string | null; url: string; mid: string | null; created: unknown; client_id: number; company: string; edate: unknown; hidden: boolean; dead: boolean }>(
    `SELECT d.id, d.kind, d.name, d.url, d.gmail_msg_id AS mid, d.created_at AS created, c.id AS client_id, c.name AS company, e.enquiry_date AS edate, c.hidden AS hidden,
            (e.id IS NOT NULL AND (e.duplicate_of IS NOT NULL OR e.binned_at IS NOT NULL)) AS dead
       FROM documents d LEFT JOIN enquiries e ON e.id=d.enquiry_id JOIN clients c ON c.id=COALESCE(d.client_id, e.client_id)`);
  for (const r of docs) {
    if (r.hidden) { noCompany++; continue; } if (r.dead) { skippedBin++; continue; }
    const src = norm(r.url); const hit = rec.get(key(src));
    let d = hit?.d ?? null, from = hit ? "record date" : ""; if (!d && r.mid && mailMap.has(r.mid)) { d = mailMap.get(r.mid)!; from = "mail date"; }
    if (!d) [d, from] = fileDate(src, r.created, r.edate);
    let type = hit?.type ?? (TYPES[r.kind] ? r.kind : "other");
    if (type === "other") type = byName(`${r.name ?? ""} ${path.basename(src)}`);
    add(src, r.company, r.client_id, type, d, from, r.name || path.basename(src).replace(/^[0-9a-f]{8}_/i, ""), `doc ${r.id}`);
  }
  // 2. papers whose file is not in the register
  const extra = await query<{ u: string; t: string; d: unknown; kind: string; company: string; client_id: number; n: string }>(
    `SELECT u, t, d, kind, company, client_id, n FROM (
       SELECT q.pdf_url AS u, NULL::text AS t, q.quote_date AS d, 'quote' AS kind, c.name AS company, c.id AS client_id, q.quote_no AS n, e.id AS eid FROM quotes q JOIN enquiries e ON e.id=q.enquiry_id JOIN clients c ON c.id=e.client_id WHERE q.pdf_url IS NOT NULL AND q.is_test IS NOT TRUE AND ${live}
       UNION ALL SELECT p.pdf_url, NULL, p.pi_date, 'pi', c.name, c.id, COALESCE(p.pi_no,''), e.id FROM proforma_invoices p JOIN enquiries e ON e.id=p.enquiry_id JOIN clients c ON c.id=e.client_id WHERE p.pdf_url IS NOT NULL AND ${live}
       UNION ALL SELECT o.pdf_url, NULL, o.po_date, 'po', c.name, c.id, COALESCE(o.po_no,''), e.id FROM purchase_orders o JOIN enquiries e ON e.id=o.enquiry_id JOIN clients c ON c.id=e.client_id WHERE o.pdf_url IS NOT NULL AND ${live}
       UNION ALL SELECT i.pdf_url, i.tally_copy_url, i.invoice_date, 'invoice', c.name, c.id, COALESCE(i.invoice_no,''), e.id FROM invoices i JOIN enquiries e ON e.id=i.enquiry_id JOIN clients c ON c.id=e.client_id WHERE ${live}
       UNION ALL SELECT j.file_url, NULL, j.challan_in_date, 'challan', c.name, c.id, COALESCE(j.challan_in_no,''), NULL FROM jobcards j JOIN clients c ON c.id=j.client_id WHERE j.file_url IS NOT NULL AND NOT c.hidden
     ) z`);
  for (const r of extra) for (const u of [r.u, r.t]) { const src = norm(u); if (!src || !/^[a-z]:\//i.test(src)) continue;
    const d = iso(r.d) ?? "2026-01-01"; add(src, r.company, r.client_id, r.kind, d, "record date", `${r.kind === "po" ? "PO" : r.kind === "pi" ? "PI" : r.kind === "invoice" ? "Invoice" : r.kind === "challan" ? "Challan" : "Quotation"} ${r.n}${path.extname(src)}`.trim(), `${r.kind}`); }

  // folder paths and unique names
  const used = new Set<string>(); const list: (Item & { folder: string; name: string })[] = [];
  const names = new Map<number, string>();
  for (const it of items.values()) {
    const co = clean(it.company).slice(0, 80) || `Company ${it.clientId}`; if (!names.has(it.clientId)) names.set(it.clientId, co);
    const ext = path.extname(it.src); let base = clean(it.base); if (!base.toLowerCase().endsWith(ext.toLowerCase())) base += ext;
    base = base.replace(/^\d{4}-\d{2}-\d{2}[ _-]+/, "");
    const folder = [co, fy(it.date), `${it.date.slice(5, 7)} ${MONTHS[+it.date.slice(5, 7) - 1]}`, TYPES[it.type] ?? TYPES.other].join("/");
    let name = `${it.date} ${base}`.slice(0, 150 - ext.length); if (!name.toLowerCase().endsWith(ext.toLowerCase())) name += ext;
    let n = 1, cand = name; while (used.has(`${folder}/${cand}`.toLowerCase())) { n++; cand = name.replace(new RegExp(`${ext.replace(".", "\\.")}$`), ` (${n})${ext}`); }
    used.add(`${folder}/${cand}`.toLowerCase()); list.push({ ...it, folder, name: cand });
  }
  fs.writeFileSync(out, JSON.stringify(list));
  let bytes = 0; for (const x of list) bytes += fs.statSync(x.src).size;
  const byType: Record<string, number> = {}, byFrom: Record<string, number> = {}; for (const x of list) { byType[x.type] = (byType[x.type] ?? 0) + 1; byFrom[x.dateFrom] = (byFrom[x.dateFrom] ?? 0) + 1; }
  console.log(JSON.stringify({ files: list.length, GB: +(bytes / 1e9).toFixed(2), companies: new Set(list.map((x) => x.clientId)).size, missingOnDisk: missing, skippedBinnedOrDuplicateEnquiries: skippedBin, skippedHiddenCompanies: noCompany, byType, dateFrom: byFrom }, null, 1));
}
main().then(() => process.exit(0));
