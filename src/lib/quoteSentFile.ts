// The file that actually went to the client, for a quotation that was not written in the app.
import fs from "node:fs";
import path from "node:path";
import { one } from "./db";
import { ATT_DIR } from "./files";
import { quoteParts } from "./quoteNumber";

export async function sentQuoteFile(id: number): Promise<{ filename: string; buffer: Buffer } | null> {
  const q = await one<{ pdf_url: string | null; own_pdf: boolean | null; written: boolean; quote_no: string; d: string | null; company: string }>(
    "SELECT q.pdf_url, q.own_pdf, (q.editor IS NOT NULL) AS written, q.quote_no, q.quote_date::text AS d, c.name AS company FROM quotes q JOIN enquiries e ON e.id=q.enquiry_id JOIN clients c ON c.id=e.client_id WHERE q.id=$1", [id]).catch(() => null);
  if (!q?.pdf_url || (!q.own_pdf && q.written) || /^https?:/i.test(q.pdf_url)) return null;
  let p = q.pdf_url;
  if (/^file:/i.test(p)) p = decodeURIComponent(p.replace(/^file:\/+/i, ""));
  const full = path.resolve(p);
  if (!full.toLowerCase().startsWith(path.resolve(ATT_DIR).toLowerCase() + path.sep) || !fs.existsSync(full)) return null;
  const buffer = fs.readFileSync(full);
  // told by its first bytes: some saved names were cut short and lost the ".pdf"
  if (!q.own_pdf && buffer.subarray(0, 4).toString("latin1") !== "%PDF") return null;
  const base = path.basename(full).replace(/^[0-9a-f]{8}_/i, "");
  // a file that carries another quotation's number was filed on the wrong one: not sent out as this one
  const mine = quoteParts(q.quote_no);
  const named = [...base.matchAll(/(?:^|[^A-Za-z0-9])[MQ][ _\-]?0*(\d{2,4})(?!\d)/gi)].map((m) => parseInt(m[1], 10));
  if (!q.own_pdf && mine && named.length && !named.includes(mine.num)) return null;
  const clean = (s: string) => s.replace(/[\\/:*?"<>|]+/g, "-");
  const filename = q.own_pdf || /\.pdf$/i.test(base) ? base.replace(/_/g, " ") : clean(`${q.company} - Quotation - ${q.quote_no}${q.d ? ` - ${q.d.split("-").reverse().join(".")}` : ""}.pdf`);
  return { filename, buffer };
}
