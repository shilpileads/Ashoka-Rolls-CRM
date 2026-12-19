// Every quotation mail we sent that never became an enquiry becomes one (grouped by conversation). Companies: matched on the recipient's contact e-mail or company domain,
// otherwise a new lead named after the address (name_ok = false so it is easy to rename). Undo file: data/orphan-quotes-undo-2026-11-03.json
// @ts-nocheck
import { getDb } from "../src/lib/db";
import fs from "node:fs";
import crypto from "node:crypto";

const FREE = /^(gmail|googlemail|yahoo|hotmail|outlook|rediffmail|ymail|live|aol|icloud|protonmail|yahoo\.co)\./i;
const fyOf = (d: Date) => { const y = d.getMonth() >= 3 ? d.getFullYear() : d.getFullYear() - 1; return { short: `${String(y).slice(2)}-${String(y + 1).slice(2)}`, long: `${y}-${String((y + 1) % 100).padStart(2, "0")}` }; };
const MGR: Record<string, string> = { manoj: "Manoj Gupta", mohit: "Mohit" };

(async () => {
  const db = await getDb();
  const q = async (s: string, p: unknown[] = []) => (await db.query<any>(s, p)).rows;
  const mails = await q(`SELECT gmail_msg_id, thread_id, sent_at, mailbox, subject, to_addr FROM emails WHERE direction='out' AND classification IN ('quotation','revised_quotation') AND enquiry_id IS NULL ORDER BY sent_at`);
  if (!mails.length) { console.log("nothing to do"); process.exit(0); }
  const groups = new Map<string, any[]>();
  for (const m of mails) { const k = m.thread_id || m.gmail_msg_id; groups.set(k, [...(groups.get(k) ?? []), m]); }
  const undo: any = { clients: [], contacts: [], enquiries: [], quotes: [], documents: [], mails: [] };
  const newClientByAddr = new Map<string, number>();
  const mgrId = async (box: string) => { const n = MGR[box]; return n ? (await q("SELECT id FROM app_users WHERE name ILIKE $1 AND active ORDER BY id LIMIT 1", [`%${n}%`]))[0]?.id ?? null : null; };
  let nEnq = 0, nNew = 0, nMatched = 0, nQuotes = 0, nSkipped = 0;
  await db.query("BEGIN");
  try {
    for (const [thread, ms] of groups) {
      const first = ms[0];
      const addrs = String(first.to_addr || "").split(/[,;]/).map((x) => (x.match(/[\w.+-]+@[\w.-]+\.\w+/) || [""])[0].toLowerCase()).filter((a) => a && !/ashokarolls|credflow|amdllp/.test(a));
      if (!addrs.length) { nSkipped++; continue; }
      let clientId: number | null = null, contactId: number | null = null;
      for (const a of addrs) { const c = (await q(`SELECT ct.id contact_id, c.id FROM contacts ct JOIN clients c ON c.id=ct.client_id WHERE lower(ct.email)=$1 AND NOT c.hidden AND NOT c.not_a_company ORDER BY c.in_tally DESC LIMIT 1`, [a]))[0]; if (c) { clientId = c.id; contactId = c.contact_id; break; } }
      if (!clientId) for (const a of addrs) { const dom = a.split("@")[1]; if (!dom || FREE.test(dom)) continue; const c = (await q(`SELECT c.id, count(*) n FROM contacts ct JOIN clients c ON c.id=ct.client_id WHERE lower(ct.email) LIKE $1 AND NOT c.hidden AND NOT c.not_a_company GROUP BY c.id ORDER BY n DESC LIMIT 1`, ["%@" + dom]))[0]; if (c) { clientId = c.id; break; } }
      if (clientId) nMatched++;
      if (!clientId) {
        const a = addrs[0], dom = a.split("@")[1];
        if (newClientByAddr.has(a)) clientId = newClientByAddr.get(a)!;
        else {
          const name = FREE.test(dom) ? a : dom;
          clientId = (await q(`INSERT INTO clients (name, customer_type, market_type, name_ok) VALUES ($1,'New Prospect','Domestic',false) RETURNING id`, [name]))[0].id;
          undo.clients.push(clientId); newClientByAddr.set(a, clientId); nNew++;
        }
      }
      if (!contactId) {
        const a = addrs[0];
        const ex = (await q("SELECT id FROM contacts WHERE client_id=$1 AND lower(email)=$2 LIMIT 1", [clientId, a]))[0];
        if (ex) contactId = ex.id; else { contactId = (await q("INSERT INTO contacts (client_id, email, is_primary) VALUES ($1,$2,false) RETURNING id", [clientId, a]))[0].id; undo.contacts.push(contactId); }
      }
      // the conversation: every mail of the thread that has no enquiry yet
      const thr = first.thread_id ? await q("SELECT gmail_msg_id, direction, enquiry_id, client_id, inbox_status, sent_at FROM emails WHERE thread_id=$1", [first.thread_id]) : ms.map((m) => ({ gmail_msg_id: m.gmail_msg_id, direction: "out", enquiry_id: null, client_id: null, inbox_status: null, sent_at: m.sent_at }));
      const hasInbound = thr.some((t) => t.direction === "in");
      const mailbox = String(first.mailbox || "");
      const source = hasInbound ? "Email" : MGR[mailbox] ? "Verbal (told to sales manager)" : "No enquiry received (quote sent)";
      const when = new Date(first.sent_at);
      const type = /new\s+(roll|roller|rollers|felt|press|bdr|rubber)|offer\s+(of|for)\s+new|manufactur|fabricat/i.test(first.subject || "") ? "new_roll" : "jobwork";
      const fy = fyOf(when), prefix = `${type === "new_roll" ? "NR" : "JW"}-${fy.short}/`;
      const cnt = (await q("SELECT COALESCE(max(substring(ref from '[0-9]+$')::int),0)::int n FROM enquiries WHERE ref LIKE $1", [prefix + "%"]))[0].n;
      const cnt2 = (await q("SELECT COALESCE(max(substring(enquiry_no from '[0-9]+$')::int),0)::int n FROM enquiries WHERE enquiry_no LIKE $1", [`AR/ENQ/${fy.long}/%`]))[0].n;
      const ref = `${prefix}${String(cnt + 1).padStart(4, "0")}`, no = `AR/ENQ/${fy.long}/${String(cnt2 + 1).padStart(4, "0")}`;
      const old = Date.now() - when.getTime() > 365 * 86400000;
      const e = (await q(
        `INSERT INTO enquiries (enquiry_no, ref, client_id, contact_id, enquiry_date, received_at, source, enquiry_type, subject, sales_manager_id, stage, status, no_enquiry_on_file, dormant)
         VALUES ($1,$2,$3,$4,$5::date,$6,$7,$8,$9,$10,'quoted','open',$11,$12) RETURNING id`,
        [no, ref, clientId, contactId, when.toISOString().slice(0, 10), when.toISOString(), source, type, String(first.subject || "").slice(0, 300), await mgrId(mailbox), !hasInbound, old]))[0].id;
      undo.enquiries.push(e); nEnq++;
      for (const t of thr) {
        if (t.enquiry_id) continue;
        undo.mails.push({ id: t.gmail_msg_id, client_id: t.client_id, inbox_status: t.inbox_status });
        await db.query("UPDATE emails SET enquiry_id=$2, client_id=$3, inbox_status=CASE WHEN inbox_status IN ('new','triage','reply') THEN 'created' ELSE inbox_status END WHERE gmail_msg_id=$1", [t.gmail_msg_id, e, clientId]);
      }
      // each quotation mail with a PDF becomes a quotation record (its own PDF is the truth); a conversation's later mails are its revisions
      let rev = 0;
      const tag = crypto.createHash("md5").update(thread).digest("hex").slice(0, 8).toUpperCase();
      for (const m of ms) {
        const pdf = (await q("SELECT saved_path FROM email_attachments WHERE email_key=$1 AND saved_path IS NOT NULL AND (lower(filename) LIKE '%.pdf' OR mime ILIKE '%pdf%') ORDER BY id LIMIT 1", [m.gmail_msg_id]))[0]?.saved_path;
        if (!pdf) continue;
        const qid = (await q(
          `INSERT INTO quotes (quote_no, enquiry_id, revision, quote_date, status, subtotal, gst_pct, pdf_url, own_pdf, sent_at, sent_to, sent_via, emailed_at, internal_notes)
           VALUES ($1,$2,$3,$4::date,'sent',0,18,$5,true,$6,$7,'email',$6,'Made from a sent quotation mail (no enquiry or quotation record existed). The PDF that was mailed is the quotation; amounts are not read.') RETURNING id`,
          [`UNNUMBERED-M${tag}`, e, rev, new Date(m.sent_at).toISOString().slice(0, 10), pdf, new Date(m.sent_at).toISOString(), addrs.join(", ")]))[0].id;
        undo.quotes.push(qid); nQuotes++; rev++;
      }
      // the attachments of the conversation become the enquiry's documents
      const docs = await q(`INSERT INTO documents (enquiry_id, client_id, kind, name, url, gmail_msg_id)
        SELECT $1, $2, a.kind, a.filename, 'file:///' || replace(a.saved_path, chr(92), '/'), a.email_key FROM email_attachments a
        WHERE a.email_key = ANY($3::text[]) AND a.saved_path IS NOT NULL AND (a.kind <> 'other' OR lower(a.filename) ~ '\\.(pdf|dwg|dxf|docx?|xlsx?)$')
        AND NOT EXISTS (SELECT 1 FROM documents d WHERE d.gmail_msg_id=a.email_key AND d.name=a.filename) RETURNING id`, [e, clientId, thr.map((t) => t.gmail_msg_id)]);
      docs.forEach((d: any) => undo.documents.push(d.id));
      await db.query("INSERT INTO activity (enquiry_id, action, detail) VALUES ($1,'Enquiry created from a sent quotation mail',$2)", [e, `${(first.subject || "").slice(0, 100)} · source: ${source}`]);
    }
    await db.query("COMMIT");
    fs.writeFileSync("../data/orphan-quotes-undo-2026-11-03.json", JSON.stringify(undo));
    console.log(`done: ${nEnq} enquiries (${nMatched} existing companies, ${nNew} new leads), ${nQuotes} quotation records, ${undo.documents.length} documents, ${undo.mails.length} mails linked, ${nSkipped} skipped (no outside address)`);
  } catch (e) { await db.query("ROLLBACK"); console.log("FAILED", String(e.message)); }
  process.exit(0);
})();
