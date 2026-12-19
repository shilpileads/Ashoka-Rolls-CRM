import fs from "node:fs";
import path from "node:path";
import { query, one, run } from "./db";

/** A quotation that was never sent, on an enquiry that has since been deleted (put in the Bin), is just a leftover draft: it is removed so it cannot keep its number taken. */
export async function purgeDraftsOfDeleted(): Promise<number> {
  try {
    const r = await query<{ id: number }>(
      `DELETE FROM quotes q USING enquiries e
       WHERE e.id=q.enquiry_id AND e.duplicate_of IS NOT NULL AND q.status='draft' AND q.sent_at IS NULL AND NOT COALESCE(q.own_pdf,false) AND NOT q.is_test RETURNING q.id`);
    return r.length;
  } catch { return 0; }   // a draft that something still points at is left alone
}
/**
 * Deleting an enquiry takes ALL its quotations with it (draft, sent to the manager, sent to the client), so the next quotation number follows the last quotation that really exists in the app.
 * A copy of what is removed is first appended to data/undo-deleted-quotes-<date>.json, so nothing is lost for good.
 */
export async function removeQuotesOfEnquiries(ids: number[]): Promise<number> {
  if (!ids.length) return 0;
  try {
    const rows = await query<Record<string, unknown>>(
      "SELECT q.*, (SELECT json_agg(l) FROM quote_lines l WHERE l.quote_id=q.id) AS lines FROM quotes q WHERE q.enquiry_id = ANY($1::int[])", [ids]);
    if (!rows.length) return 0;
    const dir = path.resolve(process.cwd(), "..", "data");
    fs.appendFileSync(path.join(dir, `undo-deleted-quotes-${new Date().toISOString().slice(0, 10)}.json`), JSON.stringify({ at: new Date().toISOString(), enquiries: ids, quotes: rows }) + "\n");
    await run("DELETE FROM quotes WHERE enquiry_id = ANY($1::int[])", [ids]);
    return rows.length;
  } catch { return 0; }   // a quotation that an order still points at is left alone
}

export function financialYear(d: Date = new Date()): string {
  const y = d.getFullYear();
  const start = d.getMonth() >= 3 ? y : y - 1; // April start
  return `${start}-${String((start + 1) % 100).padStart(2, "0")}`;
}

/** ARLLP/<initials>/<FY>/M — initials of every word, matching PMIPL / BIL style on existing quotes. */
export function clientInitials(name: string): string {
  return name
    .replace(/\(.*?\)/g, (m) => m.slice(1, -1))
    .split(/[^A-Za-z]+/)
    .filter(Boolean)
    .map((w) => w[0].toUpperCase())
    .join("")
    .slice(0, 8);
}

export async function suggestQuotePrefix(clientName: string, clientCode: string | null, on: Date = new Date(), clientId?: number) {
  const fy = financialYear(on);
  // the middle part is whatever this company's last real quotation used, so a repeat client keeps the same series
  if (clientId) {
    // a company can carry stray codes from old imports; the live series is the one most quotations use
    const mid = (await one<{ code: string }>(
      `SELECT c.code FROM (SELECT DISTINCT split_part(q.quote_no,'/',2) AS code FROM quotes q JOIN enquiries e ON e.id=q.enquiry_id
         WHERE e.client_id=$1 AND q.quote_no ~ '^ARLLP/[^/]+/[0-9]{4}-[0-9]{2}/M[0-9]+') c
       ORDER BY (SELECT count(*) FROM quotes x WHERE split_part(x.quote_no,'/',2)=c.code) DESC LIMIT 1`, [clientId]))?.code;
    if (mid) return `ARLLP/${mid}/${fy}/M`;
  }
  // a company with no quotation yet joins the main running series the office uses (SSPMPL), unless it has a code of its own
  const def = (await one<{ value: string }>("SELECT value FROM settings WHERE key='quote_default_series'"))?.value?.trim() || "SSPMPL";
  const code = clientCode?.trim() || def;
  return `ARLLP/${code}/${fy}/M`;
}

/**
 * The next quotation number. A company that already has a series of its own (ARLLP/SPL/.../M109 for Sahota) continues that series.
 * Everything else, new companies included, follows the main running series (ARLLP/SSPMPL/.../M): the last was M077 (BILT), so the next is M078.
 * Sent mail counts too, so quotations made outside the app are never reused.
 */
export async function nextQuoteNumber(on: Date = new Date(), prefix?: string): Promise<number> {
  await purgeDraftsOfDeleted();
  const fy = financialYear(on);
  const def = (await one<{ value: string }>("SELECT value FROM settings WHERE key='quote_default_series'"))?.value?.trim() || "SSPMPL";
  const maxOf = async (series: string): Promise<number> => {
    const rows = await query<{ quote_no: string }>("SELECT quote_no FROM quotes WHERE quote_no LIKE $1 AND NOT is_test", [`${series}%`]);
    // a mail sent on an enquiry that was since deleted (a test) does not keep its number taken; a mail on no enquiry still does (a quotation made outside the app)
    const mails = await query<{ s: string }>("SELECT COALESCE(m.subject,'') AS s FROM emails m LEFT JOIN enquiries e ON e.id=m.enquiry_id WHERE m.direction='out' AND m.subject LIKE $1 AND (e.id IS NULL OR (e.duplicate_of IS NULL AND e.binned_at IS NULL))", [`%${series}%`]);
    let max = 0;
    for (const r of rows) { const p = parseNo(r.quote_no); if (p) max = Math.max(max, p.n); }
    // a PI numbered like a quotation (M087-PI) also uses that number
    const pis = await query<{ pi_no: string }>("SELECT x.pi_no FROM proforma_invoices x LEFT JOIN enquiries e ON e.id=x.enquiry_id WHERE x.pi_no LIKE $1 AND (e.id IS NULL OR (e.duplicate_of IS NULL AND e.binned_at IS NULL))", [`${series}%`]);
    for (const r of pis) { const p = parseNo(r.pi_no); if (p) max = Math.max(max, p.n); }
    for (const r of mails) for (const m of r.s.matchAll(/ARLLP\/([A-Za-z]+)\/(\d{4}-\d{2})\/M(\d+)/g)) if (`ARLLP/${m[1]}/${m[2]}/M` === series) max = Math.max(max, parseInt(m[3], 10));
    return max;
  };
  const own = prefix && /^ARLLP\/[^/]+\/\d{4}-\d{2}\/M$/.test(prefix) ? prefix : null;
  if (own) { const mx = await maxOf(own); if (mx > 0) return mx + 1; }
  const main = await maxOf(`ARLLP/${def}/${fy}/M`);
  if (main > 0) return main + 1;
  const seed = await one<{ value: string }>("SELECT value FROM settings WHERE key='quote_next_number'");
  return parseInt(seed?.value ?? "1", 10);
}

export const fmtQuoteNo = (prefix: string, num: number) => `${prefix}${String(num).padStart(3, "0")}`;
/** A quotation's number: the transaction number and "-Q" (M092-Q). The PI of the same transaction is M092-PI. */
export const fmtQuoteNoQ = (prefix: string, num: number) => `${fmtQuoteNo(prefix, num)}-Q`;

/** "ARLLP/SSPMPL/2026-27/M092-Q", "...M092-PI", "...M092" or "...M066 (rev 08.10.2026)" -> { prefix: "ARLLP/SSPMPL/2026-27/M", n: 92 }; anything else (MAIL/..., a client's own number) -> null. */
export function parseNo(no: string | null | undefined): { prefix: string; n: number } | null {
  const m = String(no ?? "").trim().match(/^(ARLLP\/[^/]+\/\d{4}-\d{2}\/M)(\d+)(?:-(?:Q|PI)\d*)?(?:\s*\(.*\))?$/i);
  return m ? { prefix: m[1], n: parseInt(m[2], 10) } : null;
}
/** The number of the whole transaction, without the -Q / -PI ending or an "(outside app)" mark. */
export const noBase = (no: string | null | undefined): string => { const p = parseNo(no); return p ? fmtQuoteNo(p.prefix, p.n) : String(no ?? "").replace(/\s*\(.*\)\s*$/, "").replace(/-(Q|PI)\d*$/i, ""); };

/** A transaction (one enquiry) has ONE number, taken by the first quotation or PI made on it; every later paper of it reuses that number. */
export async function transactionNo(enquiryId: number): Promise<{ prefix: string; n: number; from: "quotation" | "PI" } | null> {
  const qs = await query<{ quote_no: string }>("SELECT quote_no FROM quotes WHERE enquiry_id=$1 AND NOT is_test ORDER BY revision, id", [enquiryId]);
  for (const q of qs) { const p = parseNo(q.quote_no); if (p) return { ...p, from: "quotation" }; }
  const ps = await query<{ pi_no: string | null }>("SELECT pi_no FROM proforma_invoices WHERE enquiry_id=$1 ORDER BY revision, id", [enquiryId]);
  for (const x of ps) { const p = parseNo(x.pi_no); if (p) return { ...p, from: "PI" }; }
  return null;
}

/** The line shown on a transaction: its number, and which papers carry it ("Quotation NA" when there is none). */
export function txnSummary(quoteNos: (string | null | undefined)[], piNos: (string | null | undefined)[]): { number: string; quotation: string | null; pi: string | null } | null {
  const short = (n: string) => n.replace(/^ARLLP\/[^/]+\/\d{4}-\d{2}\//, "").replace(/\s*\(.*\)\s*$/, "");
  const q = quoteNos.find((x) => parseNo(x)), p = piNos.find((x) => parseNo(x));
  const first = parseNo(q ?? p);
  if (!first) return null;
  return { number: `M${String(first.n).padStart(3, "0")}`, quotation: q ? short(q) : null, pi: p ? short(p) : null };
}

/** What to say about a number typed or read from a file: is it another job's PI, or different from what this transaction already uses? */
export async function numberHint(no: string, enquiryId: number | null): Promise<{ tone: "warn" | "ok"; text: string } | null> {
  const p = parseNo(no); if (!p) return null;
  const base = fmtQuoteNo(p.prefix, p.n);
  const elsewhere = await one<{ company: string; pi_no: string; enquiry_id: number }>(
    `SELECT c.name AS company, x.pi_no, x.enquiry_id FROM proforma_invoices x JOIN enquiries e ON e.id=x.enquiry_id JOIN clients c ON c.id=e.client_id
     WHERE lower(x.pi_no) LIKE lower($1) || '-pi%' AND ($2::int IS NULL OR x.enquiry_id <> $2) AND e.duplicate_of IS NULL ORDER BY x.id LIMIT 1`, [base, enquiryId]);
  if (elsewhere) return { tone: "warn", text: `${base.split("/").pop()} is already the number of the PI of ${elsewhere.company} (${elsewhere.pi_no.split("/").pop()}). One number belongs to one transaction: use a different number for this one.` };
  if (!enquiryId) return null;
  const t = await transactionNo(enquiryId); if (!t) return null;
  if (t.prefix === p.prefix && t.n === p.n) return { tone: "ok", text: `Same number as this transaction's ${t.from}: ${base.split("/").pop()}.` };
  return { tone: "warn", text: `This transaction already uses the number ${fmtQuoteNo(t.prefix, t.n).split("/").pop()} (on its ${t.from}); the file says ${base.split("/").pop()}. Use the transaction's number, so every paper of it carries one number.` };
}
