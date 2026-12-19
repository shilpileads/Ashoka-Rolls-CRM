// READ-ONLY dry run of the real reconciliation: start from each Tally invoice (client, date, amount) and look in the MAILS for its documents:
//   a PO / PI / quotation / challan / invoice mail of THE SAME CLIENT, dated before the invoice (up to 15 months) or just after it, that carries the SAME AMOUNT in an attachment
//   (the invoice's value before GST, or its total with GST, within Rs 1).
// Evidence = same client + same amount + sensible date order. Nothing is written. Output: data/match-invoices-to-mails-2026-11-11.json and a summary here.  Stop the app first.
// @ts-nocheck
import fs from "fs";
import { getDb } from "../src/lib/db";
const AMT = /\d{1,3}(?:,\d{2,3})+(?:\.\d{1,2})?|\d{4,9}(?:\.\d{1,2})?/g;
const toNum = (t: string) => parseFloat(t.replace(/,/g, ""));
(async () => {
  const db = await getDb();
  const q = async (s: string, p: any[] = []) => (await db.query(s, p)).rows;
  const inv = await q(`SELECT i.id, i.invoice_no, i.invoice_date::text d, i.amount::float8 amt, COALESCE(i.gst_pct,18)::float8 gst, e.client_id, c.name FROM invoices i JOIN enquiries e ON e.id=i.enquiry_id JOIN clients c ON c.id=e.client_id WHERE i.tally_guid IS NOT NULL AND i.amount > 1000`);
  console.log("tally invoices to trace:", inv.length);
  // the amounts written in the attachments of PO / PI / quotation / challan / invoice mails, by client
  const kindOf = (c: string) => (c === "po" ? "po" : c === "pi" ? "pi" : c === "quotation" || c === "revised_quotation" ? "quote" : c === "invoice" || c === "invoice_issued" ? "invoice" : "other");
  const byClient = new Map<number, Map<number, { mail: string; kind: string; at: string; mb: string; file: string }[]>>();
  let last = 0, n = 0;
  for (;;) {
    const rows = await q(`SELECT a.id, a.filename, left(a.text_content, 30000) t, m.gmail_msg_id k, m.client_id, lower(m.classification) cls, m.sent_at::date::text at, m.mailbox mb
      FROM email_attachments a JOIN emails m ON m.gmail_msg_id=a.email_key
      WHERE a.id > $1 AND a.text_content IS NOT NULL AND m.client_id IS NOT NULL AND lower(m.classification) NOT IN ('payment','payment_reminder','report','vendor','internal') ORDER BY a.id LIMIT 1000`, [last]);
    if (!rows.length) break;
    for (const r of rows) {
      last = r.id; n++;
      const kind = kindOf(r.cls); if (!kind) continue;
      const m = byClient.get(r.client_id) ?? byClient.set(r.client_id, new Map()).get(r.client_id)!;
      for (const t of new Set<string>(r.t.match(AMT) ?? [])) { const v = Math.round(toNum(t)); if (v < 1000 || v > 999999999) continue; (m.get(v) ?? m.set(v, []).get(v)!).push({ mail: r.k, kind, at: r.at, mb: r.mb, file: r.filename }); }
    }
  }
  console.log("document attachments indexed:", n, "| clients with documents:", byClient.size);
  const day = (a: string, b: string) => (Date.parse(a) - Date.parse(b)) / 86400000;
  const res: any[] = [];
  const tot = { traced: 0, po: 0, pi: 0, quote: 0, invoice: 0, any: 0, all3: 0 };
  for (const i of inv) {
    const m = byClient.get(i.client_id); if (!m) continue;
    const taxable = i.amt / (1 + i.gst / 100);
    const hits: Record<string, any[]> = { po: [], pi: [], quote: [], invoice: [], other: [] };
    for (const v of [Math.round(taxable), Math.round(i.amt)]) for (const dv of [-1, 0, 1]) for (const d of m.get(v + dv) ?? []) {
      const gap = day(i.d, d.at); // days between the document and the invoice (positive: document before the invoice)
      if (gap < -10 || gap > 450) continue;
      if (!hits[d.kind].some((x) => x.mail === d.mail)) hits[d.kind].push({ ...d, gap: Math.round(gap) });
    }
    if (!Object.values(hits).some((a) => a.length)) continue;
    tot.traced++; if (hits.po.length) tot.po++; if (hits.pi.length) tot.pi++; if (hits.quote.length) tot.quote++; if (hits.invoice.length) tot.invoice++;
    if (hits.po.length && hits.pi.length && hits.quote.length) tot.all3++;
    res.push({ id: i.id, no: i.invoice_no, client: i.name, date: i.d, amt: i.amt, hits });
  }
  tot.any = tot.traced;
  console.log(`of ${inv.length} Tally invoices, the mails hold a same-client, same-amount document for: ${tot.traced} (PO for ${tot.po}, PI for ${tot.pi}, quotation for ${tot.quote}, an invoice mail for ${tot.invoice}; other kinds of mail: see file); all three PO+PI+quotation for ${tot.all3}`);
  const uniq = (a: any[]) => a.length === 1;
  console.log("exactly one candidate (unambiguous):", JSON.stringify({ po: res.filter((r) => uniq(r.hits.po)).length, pi: res.filter((r) => uniq(r.hits.pi)).length, quote: res.filter((r) => uniq(r.hits.quote)).length }));
  console.log("examples:"); for (const r of res.filter((x) => x.hits.po.length && x.hits.pi.length).slice(0, 4)) console.log(" ", r.client, r.no, r.date, r.amt, "| PO:", r.hits.po.map((h: any) => `${h.mb}@ ${h.at}`).join(";"), "| PI:", r.hits.pi.map((h: any) => `${h.mb}@ ${h.at}`).join(";"), "| quote:", r.hits.quote.map((h: any) => `${h.mb}@ ${h.at}`).join(";"));
  fs.writeFileSync("C:/AshokaRolls/data/match-invoices-to-mails-wide-2026-11-11.json", JSON.stringify(res));
  process.exit(0);
})();
