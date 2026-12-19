import { getDb } from "../src/lib/db";
import fs from "node:fs";
const CO = /\b(pvt|private|ltd|limited|llp|industries|mills?|papers?|boards?|packaging|enterprises?|corporation|corp|company|co\.|traders|engineering|works|steel|steels|exports?|polymers|textiles?|chemicals?|group|foundry|metals?|alloys?)\b/i;
const BAD = /ashoka|@|www\.|http|^from:|^to:|^subject:|^sent:|unsubscribe|regards|disclaimer|confidential/i;
(async () => {
  const db = await getDb();
  const q = async <T = any>(s: string, p: unknown[] = []) => (await db.query<T>(s, p)).rows;
  const ids = (await q<{ id: number; name: string }>(
    "SELECT id, name FROM clients WHERE not_a_company AND NOT in_tally AND NOT hidden ORDER BY name")).map((r) => r);
  const out: string[] = [];
  for (const c of ids) {
    out.push(`\n===== #${c.id} ${c.name}`);
    const enq = await q("SELECT id, enquiry_no, subject, stage, status, enquiry_date::text d FROM enquiries WHERE client_id=$1 ORDER BY id LIMIT 6", [c.id]);
    out.push("enquiries: " + enq.map((e) => `${e.enquiry_no} [${e.stage}/${e.status}] ${e.d ?? ""} ${(e.subject ?? "").slice(0, 70)}`).join(" | "));
    const ct = await q("SELECT name, designation, email, phone FROM contacts WHERE client_id=$1 LIMIT 6", [c.id]);
    out.push("contacts: " + ct.map((x) => `${x.name ?? ""} <${x.email ?? ""}> ${x.designation ?? ""} ${x.phone ?? ""}`).join(" | "));
    const docs = await q(`SELECT 'PO' k, p.po_no n, p.value::text v FROM purchase_orders p JOIN enquiries e ON e.id=p.enquiry_id WHERE e.client_id=$1
                          UNION ALL SELECT 'INV', i.invoice_no, i.amount::text FROM invoices i JOIN enquiries e ON e.id=i.enquiry_id WHERE e.client_id=$1
                          UNION ALL SELECT 'QUOTE', q.quote_no, q.subtotal::text FROM quotes q JOIN enquiries e ON e.id=q.enquiry_id WHERE e.client_id=$1 LIMIT 8`, [c.id]);
    out.push("docs: " + docs.map((d) => `${d.k} ${d.n} ${d.v ?? ""}`).join(" | "));
    const mails = await q("SELECT subject, from_name, from_addr, to_addr, direction, left(body_text, 4000) b FROM emails WHERE client_id=$1 ORDER BY sent_at DESC NULLS LAST LIMIT 12", [c.id]);
    out.push("mail subjects: " + mails.slice(0, 5).map((m) => `(${m.direction}) ${(m.subject ?? "").slice(0, 70)}`).join(" | "));
    out.push("from: " + [...new Set(mails.map((m) => `${m.from_name ?? ""} <${m.from_addr}>`))].slice(0, 4).join(" | "));
    const cand = new Map<string, number>();
    for (const m of mails) for (const l of (m.b ?? "").split(/\r?\n/).map((s: string) => s.trim())) {
      if (l.length > 5 && l.length < 70 && CO.test(l) && !BAD.test(l)) cand.set(l, (cand.get(l) ?? 0) + 1);
    }
    out.push("company lines in mail: " + [...cand.entries()].sort((a, b) => b[1] - a[1]).slice(0, 5).map(([k, v]) => `${k} (${v})`).join(" | "));
    // invoice / ledger buyer names stored in billing data
    const att = await q(`SELECT a.filename, left(a.text_content, 300) t FROM email_attachments a JOIN emails m ON m.gmail_msg_id=a.email_key WHERE m.client_id=$1 AND a.text_content IS NOT NULL ORDER BY length(a.text_content) DESC LIMIT 2`, [c.id]).catch(() => []);
    out.push("attachments: " + att.map((a: any) => `${a.filename}: ${(a.t ?? "").replace(/\s+/g, " ").slice(0, 160)}`).join(" || "));
  }
  fs.writeFileSync("../data/resolve17.txt", out.join("\n"));
  console.log(out.join("\n").slice(0, 60000));
  process.exit(0);
})();
