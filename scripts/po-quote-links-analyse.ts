// Reads every purchase order that is not linked to a quotation and works out which quotation it is for, from everything the app has:
//   1. the PO mail sits in the same mail thread as the mail the quotation went in
//   2. the PO PDF names the quotation number
//   3. the PO value equals the quotation total (ex GST, or with GST)
//   4. the PO sits on an enquiry that has exactly one quotation
//   5. the PO PDF carries the roller size (dia and face length) of exactly one of the company's quotations
//   6. only one quotation of that company went out in the 150 days before the PO
// READ-ONLY. Writes data/po-quote-links-proposal-2026-11-05.json and .md. Run: npx tsx scripts/po-quote-links-analyse.ts
// @ts-nocheck
import fs from "node:fs";
import { getDb } from "../src/lib/db";
const pdfParse = require("pdf-parse");

async function pdfText(p: string): Promise<string> {
  try {
    if (!p || !fs.existsSync(p) || !/\.pdf$/i.test(p)) return "";
    const buf = fs.readFileSync(p);
    const r = pdfParse.PDFParse ? await new pdfParse.PDFParse({ data: buf }).getText() : await pdfParse(buf);
    return String(r.text ?? "").slice(0, 20000);
  } catch { return ""; }
}

(async () => {
  const db = await getDb(); const q = async (s: string, p: unknown[] = []) => (await db.query<any>(s, p)).rows;
  const pos = await q(`SELECT po.id, po.po_no, po.po_date::text pd, po.value::float8 v, po.pdf_url, po.enquiry_id, e.client_id, c.name cname
                       FROM purchase_orders po JOIN enquiries e ON e.id=po.enquiry_id JOIN clients c ON c.id=e.client_id
                       WHERE po.quote_id IS NULL ORDER BY po.id`);
  const quotes = await q(`SELECT q.id, q.quote_no, q.revision, q.quote_date::text qd, COALESCE(q.sent_at, q.handed_at, q.quote_date::timestamptz)::date::text sd, q.subtotal::float8 sub, q.gst_pct::float8 gst, q.enquiry_id, q.status, e.client_id
                          FROM quotes q JOIN enquiries e ON e.id=q.enquiry_id WHERE NOT q.is_test`);
  const lines = await q(`SELECT l.quote_id, r.dia::float8 dia, r.fl::float8 fl FROM quote_lines l JOIN enquiry_rolls r ON r.id=l.roll_id WHERE r.dia IS NOT NULL`);
  const qLines = new Map<number, { dia: number; fl: number | null }[]>(); for (const l of lines) qLines.set(l.quote_id, [...(qLines.get(l.quote_id) ?? []), { dia: l.dia, fl: l.fl }]);
  // threads: the mails each quotation went in (outgoing mails on its enquiry, plus the exact message id)
  const qThreads = new Map<number, Set<string>>();
  for (const x of await q(`SELECT q.id qid, m.thread_id FROM quotes q JOIN emails m ON (m.gmail_msg_id=q.sent_message_id OR (m.enquiry_id=q.enquiry_id AND m.direction='out' AND m.classification='quotation')) WHERE m.thread_id IS NOT NULL`)) { (qThreads.get(x.qid) ?? qThreads.set(x.qid, new Set()).get(x.qid)!).add(x.thread_id); }
  // the mail each PO came in (its PDF is an attachment of that mail)
  const poThread = new Map<number, string>();
  for (const x of await q(`SELECT po.id pid, m.thread_id FROM purchase_orders po JOIN email_attachments a ON a.saved_path=po.pdf_url JOIN emails m ON m.gmail_msg_id=a.email_key WHERE po.quote_id IS NULL AND m.thread_id IS NOT NULL`)) poThread.set(x.pid, x.thread_id);

  const byClient = new Map<number, any[]>(); for (const x of quotes) byClient.set(x.client_id, [...(byClient.get(x.client_id) ?? []), x]);
  const DAY = 86400000, t = (d: string) => Date.parse(d + "T00:00:00Z");
  const out: any[] = []; const stat: Record<string, number> = {};
  for (const po of pos) {
    const poDate = po.pd ?? new Date().toISOString().slice(0, 10);
    const cands = (byClient.get(po.client_id) ?? []).filter((x) => t(x.sd) <= t(poDate) + 3 * DAY && x.status !== "superseded");
    if (!cands.length) { stat.no_quotation_for_company = (stat.no_quotation_for_company ?? 0) + 1; continue; }
    const text = await pdfText(po.pdf_url);
    const nums = cands.map((x) => { const m = x.quote_no.match(/M\d{2,4}$/); return m ? m[0] : null; });
    const score = new Map<number, { s: number; why: string[] }>();
    const add = (qid: number, s: number, why: string) => { const c = score.get(qid) ?? { s: 0, why: [] }; c.s += s; c.why.push(why); score.set(qid, c); };
    for (const x of cands) {
      const th = poThread.get(po.id);
      if (th && qThreads.get(x.id)?.has(th)) add(x.id, 100, "PO mail is in the same mail thread as the quotation mail");
      const n = x.quote_no.match(/M\d{2,4}$/)?.[0];
      if (n && text && new RegExp(`(^|[^A-Za-z0-9])${n}([^0-9]|$)`).test(text)) add(x.id, 90, `PO names ${n}`);
      if (po.v > 0 && (Math.abs(po.v - x.sub) <= Math.max(2, x.sub * 0.005) || Math.abs(po.v - x.sub * (1 + (x.gst ?? 18) / 100)) <= Math.max(2, x.sub * 0.005))) add(x.id, 80, "PO value = quotation total");
      if (x.enquiry_id === po.enquiry_id) add(x.id, 5, "same enquiry");
      const ls = qLines.get(x.id) ?? [];
      if (text && ls.length && ls.every((l) => text.includes(String(Math.round(l.dia))) && (!l.fl || text.includes(String(Math.round(l.fl)))))) add(x.id, 60, "roller size on the PO matches the quotation");
    }
    const sameEnq = cands.filter((x) => x.enquiry_id === po.enquiry_id);
    if (sameEnq.length === 1) add(sameEnq[0].id, 40, "only quotation on the PO's enquiry");
    const recent = cands.filter((x) => t(poDate) - t(x.sd) <= 150 * DAY);
    if (recent.length === 1) add(recent[0].id, 30, "only quotation of this company in the 150 days before");
    const ranked = [...score.entries()].sort((a, b) => b[1].s - a[1].s);
    if (!ranked.length) { stat.nothing_to_go_on = (stat.nothing_to_go_on ?? 0) + 1; continue; }
    const [qid, best] = ranked[0]; const second = ranked[1]?.[1].s ?? 0;
    const qq = cands.find((x) => x.id === qid);
    const level = best.s >= 80 && best.s - second >= 20 ? "high" : best.s >= 40 && best.s - second >= 20 ? "medium" : "low";
    stat[level] = (stat[level] ?? 0) + 1;
    out.push({ po_id: po.id, po_no: po.po_no, po_date: po.pd, value: po.v, company: po.cname, from_enquiry: po.enquiry_id, quote_id: qid, quote_no: qq.quote_no, quote_enquiry: qq.enquiry_id, moves: qq.enquiry_id !== po.enquiry_id, level, score: best.s, why: best.why });
  }
  fs.writeFileSync("../data/po-quote-links-proposal-2026-11-05.json", JSON.stringify(out));
  let md = `# POs to link to quotations (${out.length} proposals from ${pos.length} unlinked POs)\n\n` + Object.entries(stat).map(([k, v]) => `- ${k}: ${v}`).join("\n") + "\n\n";
  for (const lvl of ["high", "medium", "low"]) {
    md += `\n## ${lvl}\n`;
    for (const r of out.filter((x) => x.level === lvl).slice(0, 400)) md += `- ${r.company}: PO ${r.po_no ?? "?"} (${r.po_date ?? "?"}, ${r.value ? "Rs " + Math.round(r.value) : "no value"}) -> ${r.quote_no}${r.moves ? " [on another enquiry: would move]" : ""} - ${r.why.join("; ")}\n`;
  }
  fs.writeFileSync("../data/po-quote-links-proposal-2026-11-05.md", md);
  console.log("unlinked POs:", pos.length, "| outcome:", JSON.stringify(stat));
  console.log("high & no move:", out.filter((r) => r.level === "high" && !r.moves).length, "| high & would move:", out.filter((r) => r.level === "high" && r.moves).length);
  console.log("sample high:", out.filter((r) => r.level === "high").slice(0, 5).map((r) => `${r.company.slice(0, 25)} PO ${r.po_no} -> ${r.quote_no} [${r.why.join("; ")}]`));
  process.exit(0);
})();
