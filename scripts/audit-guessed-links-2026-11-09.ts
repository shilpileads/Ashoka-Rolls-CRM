// READ-ONLY audit. For every mail that is linked to an enquiry only by a guess ("...latest_enquiry"), look for HARD evidence of which enquiry it belongs to:
//  - a quotation / PO / PI / invoice number it carries (refs) or its text names, that exists in the app on one enquiry
//  - the very same attached file (sha1) sitting on a mail that is certainly linked
//  - another mail of the same thread that is certainly linked
// Prints how many are confirmed (guess was right), would MOVE (guess was wrong, evidence points elsewhere), conflict (evidence points to several) or have NO evidence. Writes data/audit-guessed-links-2026-11-09.json. Stop the app first.
// @ts-nocheck
import fs from "fs";
import { getDb } from "../src/lib/db";
const N = (c: string) => `regexp_replace(upper(COALESCE(${c},'')),'[^A-Z0-9]','','g')`;
const CERT = (a: string) => `(COALESCE(${a}.matched_by,'') NOT LIKE '%latest_enquiry%' AND COALESCE(${a}.matched_by,'') NOT LIKE 'client_name%' AND COALESCE(${a}.matched_by,'') <> 'thread' AND COALESCE(${a}.matched_by,'') <> 'guess removed')`;
(async () => {
  const db = await getDb();
  const q = async (s: string, p: any[] = []) => (await db.query(s, p)).rows;
  const evRows = await q(`
    WITH g AS (SELECT gmail_msg_id id, thread_hex, enquiry_id cur, refs::jsonb refs, lower(classification) cls FROM emails WHERE enquiry_id IS NOT NULL AND matched_by LIKE '%latest_enquiry%'),
    ev AS (
      SELECT g.id, 'po' src, p.enquiry_id enq FROM g, jsonb_array_elements_text(COALESCE(g.refs->'po','[]'::jsonb)) r JOIN purchase_orders p ON ${N("p.po_no")} = ${N("r")} AND length(${N("r")}) >= 5 WHERE p.enquiry_id IS NOT NULL
      UNION ALL SELECT g.id, 'pi', p.enquiry_id FROM g, jsonb_array_elements_text(COALESCE(g.refs->'pi','[]'::jsonb)) r JOIN proforma_invoices p ON ${N("p.pi_no")} = ${N("r")} AND length(${N("r")}) >= 5 WHERE p.enquiry_id IS NOT NULL
      UNION ALL SELECT g.id, 'invoice', i.enquiry_id FROM g, jsonb_array_elements_text(COALESCE(g.refs->'invoice','[]'::jsonb)) r JOIN invoices i ON ${N("i.invoice_no")} = ${N("r")} AND length(${N("r")}) >= 5 WHERE i.enquiry_id IS NOT NULL
      UNION ALL SELECT g.id, 'quote', qq.enquiry_id FROM g, jsonb_array_elements_text(COALESCE(g.refs->'quote','[]'::jsonb)) r JOIN quotes qq ON lower(qq.quote_no) = lower(r) AND NOT qq.is_test WHERE qq.enquiry_id IS NOT NULL
      UNION ALL SELECT g.id, 'file', m2.enquiry_id FROM g JOIN email_attachments a ON a.email_key = g.id AND a.sha1 IS NOT NULL AND COALESCE(a.size,0) > 20000
        JOIN email_attachments b ON b.sha1 = a.sha1 AND b.email_key <> a.email_key JOIN emails m2 ON m2.gmail_msg_id = b.email_key AND m2.enquiry_id IS NOT NULL AND ${CERT("m2")}
      UNION ALL SELECT g.id, 'thread', m3.enquiry_id FROM g JOIN emails m3 ON m3.thread_hex = g.thread_hex AND m3.gmail_msg_id <> g.id AND m3.enquiry_id IS NOT NULL AND ${CERT("m3")}
    ) SELECT id, array_agg(DISTINCT enq) enqs, array_agg(DISTINCT src) srcs FROM ev GROUP BY id`);
  const g = await q(`SELECT gmail_msg_id id, enquiry_id cur, lower(classification) cls, direction, thread_hex FROM emails WHERE enquiry_id IS NOT NULL AND matched_by LIKE '%latest_enquiry%'`);
  const evBy = new Map(evRows.map((r) => [r.id, r]));
  const out = { confirmed: [], move: [], conflict: [], none: [] } as Record<string, any[]>;
  for (const m of g) {
    const e = evBy.get(m.id);
    if (!e) { out.none.push({ id: m.id, cur: m.cur, cls: m.cls }); continue; }
    if (e.enqs.length > 1) out.conflict.push({ id: m.id, cur: m.cur, enqs: e.enqs, srcs: e.srcs, cls: m.cls });
    else if (e.enqs[0] === m.cur) out.confirmed.push({ id: m.id, cur: m.cur, srcs: e.srcs, cls: m.cls });
    else out.move.push({ id: m.id, cur: m.cur, to: e.enqs[0], srcs: e.srcs, cls: m.cls });
  }
  console.log("guessed mails:", g.length);
  for (const k of Object.keys(out)) console.log(k.padEnd(10), out[k].length);
  const byCls = (arr: any[]) => Object.entries(arr.reduce((o, x) => ((o[x.cls ?? "?"] = (o[x.cls ?? "?"] ?? 0) + 1), o), {})).sort((a: any, b: any) => b[1] - a[1]).slice(0, 7);
  console.log("NO evidence by class:", JSON.stringify(byCls(out.none)));
  console.log("MOVE by evidence:", JSON.stringify(Object.entries(out.move.reduce((o, x) => { const k = x.srcs.join("+"); o[k] = (o[k] ?? 0) + 1; return o; }, {}))));
  console.log("CONFIRMED by evidence:", JSON.stringify(Object.entries(out.confirmed.reduce((o, x) => { const k = x.srcs.join("+"); o[k] = (o[k] ?? 0) + 1; return o; }, {})).slice(0, 8)));
  fs.writeFileSync("C:/AshokaRolls/data/audit-guessed-links-2026-11-09.json", JSON.stringify(out));
  process.exit(0);
})();
