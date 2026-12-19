// READ-ONLY. Starting from the Tally invoices: for each invoice number, is it written in any mail (subject / body) or attachment text? Which mailbox? Does that mail's thread also hold a PO / PI / quotation mail?
// Writes data/audit-invoice-to-mail-2026-11-11.json (invoice id -> mails). Stop the app first.
// @ts-nocheck
import fs from "fs";
import { getDb } from "../src/lib/db";
const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, "");
(async () => {
  const db = await getDb();
  const inv = (await db.query(`SELECT id, invoice_no, enquiry_id, invoice_date::text d FROM invoices WHERE tally_guid IS NOT NULL AND length(invoice_no) >= 6`)).rows;
  const keyToIds = new Map<string, number[]>();
  for (const i of inv) { const k = norm(i.invoice_no); if (k.length >= 6) (keyToIds.get(k) ?? keyToIds.set(k, []).get(k)!).push(i.id); }
  console.log("tally invoices with a usable number:", inv.length, "| distinct numbers:", keyToIds.size);
  const found = new Map<number, Set<string>>(); // invoice id -> mail keys
  const tok = /[A-Za-z0-9][A-Za-z0-9\/\-._]{4,}/g;
  const scan = (text: string, mailKey: string) => {
    if (!text) return;
    for (const t of text.match(tok) ?? []) {
      if (!/\d/.test(t)) continue;
      const k = norm(t);
      const ids = keyToIds.get(k);
      if (ids) for (const id of ids) (found.get(id) ?? found.set(id, new Set()).get(id)!).add(mailKey);
    }
  };
  let last = 0, n = 0;
  for (;;) { // attachments
    const rows = (await db.query(`SELECT id, email_key, left(text_content, 20000) t FROM email_attachments WHERE id > $1 AND text_content IS NOT NULL ORDER BY id LIMIT 1500`, [last])).rows;
    if (!rows.length) break;
    for (const r of rows) { scan(r.t, r.email_key); last = r.id; n++; }
  }
  console.log("attachments scanned:", n);
  let lastKey = ""; n = 0;
  for (;;) { // mail subjects and bodies
    const rows = (await db.query(`SELECT gmail_msg_id, subject, left(body_text, 6000) b FROM emails WHERE gmail_msg_id > $1 ORDER BY gmail_msg_id LIMIT 1500`, [lastKey])).rows;
    if (!rows.length) break;
    for (const r of rows) { scan(`${r.subject ?? ""} ${r.b ?? ""}`, r.gmail_msg_id); lastKey = r.gmail_msg_id; n++; }
  }
  console.log("mails scanned:", n);
  const mailInfo = new Map<string, { mailbox: string; cls: string; dir: string; thread: string | null; enq: number | null }>();
  const keys = [...new Set([...found.values()].flatMap((s) => [...s]))];
  for (let i = 0; i < keys.length; i += 2000) for (const m of (await db.query(`SELECT gmail_msg_id k, mailbox, lower(classification) cls, direction dir, thread_hex thread, enquiry_id enq FROM emails WHERE gmail_msg_id = ANY($1::text[])`, [keys.slice(i, i + 2000)])).rows) mailInfo.set(m.k, m);
  const byBox: Record<string, number> = {}, byCls: Record<string, number> = {};
  for (const [id, ks] of found) { const boxes = new Set([...ks].map((k) => mailInfo.get(k)?.mailbox ?? "?")); for (const b of boxes) byBox[b] = (byBox[b] ?? 0) + 1; const cl = new Set([...ks].map((k) => mailInfo.get(k)?.cls ?? "?")); for (const c of cl) byCls[c] = (byCls[c] ?? 0) + 1; }
  console.log(`invoices whose number is written in at least one mail or attachment: ${found.size} of ${inv.length}`);
  console.log("by mailbox:", JSON.stringify(byBox));
  console.log("by what kind of mail:", JSON.stringify(Object.fromEntries(Object.entries(byCls).sort((a: any, b: any) => b[1] - a[1]).slice(0, 8))));
  // does the same thread also hold a PO / PI / quotation mail?
  const threads = new Set<string>(); for (const ks of found.values()) for (const k of ks) { const t = mailInfo.get(k)?.thread; if (t) threads.add(t); }
  const tc = new Map<string, Set<string>>();
  for (const t of [...threads].reduce<string[][]>((a, x, i) => { (a[Math.floor(i / 1500)] ??= []).push(x); return a; }, []))
    for (const r of (await db.query(`SELECT thread_hex t, lower(classification) c FROM emails WHERE thread_hex = ANY($1::text[]) AND lower(classification) IN ('po','pi','quotation','revised_quotation','enquiry')`, [t])).rows) (tc.get(r.t) ?? tc.set(r.t, new Set()).get(r.t)!).add(r.c);
  let withPo = 0, withPi = 0, withQuote = 0, withEnq = 0;
  for (const ks of found.values()) { const cs = new Set<string>(); for (const k of ks) { const t = mailInfo.get(k)?.thread; if (t) for (const c of tc.get(t) ?? []) cs.add(c); } if (cs.has("po")) withPo++; if (cs.has("pi")) withPi++; if (cs.has("quotation") || cs.has("revised_quotation")) withQuote++; if (cs.has("enquiry")) withEnq++; }
  console.log(`of those, the same mail thread also holds: a PO mail ${withPo}, a PI mail ${withPi}, a quotation mail ${withQuote}, an enquiry mail ${withEnq}`);
  fs.writeFileSync("C:/AshokaRolls/data/audit-invoice-to-mail-2026-11-11.json", JSON.stringify([...found].map(([id, ks]) => ({ id, mails: [...ks].map((k) => ({ k, ...(mailInfo.get(k) ?? {}) })) }))));
  process.exit(0);
})();
