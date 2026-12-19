// Turns stored emails into the business record: conversations -> enquiries -> quotes / POs / PIs / invoices,
// with the right client, stage and sales manager. Idempotent: safe to run again after rules improve.
import { getDb } from "../db";
import { classify, normQuoteRef } from "./classify";
import { processBilling } from "./billing";
import { parseQuoteText } from "./run";
import { readRollsInto } from "../rollRead";
import { refLabel } from "../clientRef";

export interface Report { step: string; detail: string }

const BUSINESS_KINDS = ["enquiry", "quotation", "revised_quotation", "po", "pi", "invoice", "regret", "followup"];
const FREE = ["gmail.com", "yahoo.com", "yahoo.co.in", "yahoo.in", "hotmail.com", "outlook.com", "rediffmail.com", "live.com", "icloud.com", "ymail.com", "aol.com", "protonmail.com"];

const fyOf = (d: Date) => { const y = d.getFullYear(); const s = d.getMonth() >= 3 ? y : y - 1; return `${s}-${String((s + 1) % 100).padStart(2, "0")}`; };
const cleanSubject = (s: string) => s.replace(/^(\s*(re|fwd?|fw|aw)\s*:\s*)+/i, "").replace(/\s+/g, " ").trim().slice(0, 300);

function jobworkKinds(t: string): string | null {
  const k: string[] = [];
  if (/re-?\s?coat|re-?\s?cover|re-?\s?rubber|recoating|rubber\s+(coat|cover|lining)|polyurethane|ceramic\s+coat/i.test(t)) k.push("Recoating");
  if (/\bgrind|regrind|crown(ing)?\b/i.test(t)) k.push("Grinding");
  if (/\brepair|journal|bearing\s+seat|shaft\s+(change|repair)|re-?\s?machin/i.test(t)) k.push("Repair");
  return k.length ? k.join(" + ") : null;
}
const isNewRoll = (t: string) => /\bnew\s+(roll|roller|rolls|press|felt|couch|wire)|manufactur|fabricat|supply\s+of\s+(new\s+)?roll/i.test(t);

/** opts.mailbox: map only the mail of one mailbox (e.g. "info"); everything else already in the app is left exactly as it is. */
export async function consolidate(log: (r: Report) => void = () => {}, opts: { mailbox?: string } = {}) {
  const db = await getDb();
  const mb = opts.mailbox ? opts.mailbox.replace(/[^a-z0-9]/gi, "") : "";
  const MB = mb ? ` AND mailbox='${mb}'` : "";        // for queries on emails without an alias
  const MBm = mb ? ` AND m.mailbox='${mb}'` : "";     // for queries that call emails "m"
  const say = (step: string, detail: string) => log({ step, detail });

  // 0. re-read every stored email with the current rules (system mails, billing notes, enquiries ...) --------------
  {
    let last = "", n = 0;
    for (;;) {
      const rows = (await db.query<{ id: string; from_addr: string | null; to_addr: string | null; cc_addr: string | null; subject: string | null; body_text: string | null; atts: { f: string; t: string }[] | null }>(
        `SELECT m.gmail_msg_id AS id, m.from_addr, m.to_addr, m.cc_addr, m.subject, left(m.body_text, 6000) AS body_text,
                (SELECT json_agg(json_build_object('f', a.filename, 't', left(COALESCE(a.text_content,''), 2500))) FROM email_attachments a WHERE a.email_key = m.gmail_msg_id) AS atts
         FROM emails m WHERE m.gmail_msg_id > $1${MBm} ORDER BY m.gmail_msg_id LIMIT 1000`, [last])).rows;
      if (rows.length === 0) break;
      last = rows[rows.length - 1].id;
      for (const r of rows) {
        const split = (s: string | null) => (s ?? "").split(",").map((x) => x.trim()).filter(Boolean);
        const c = classify({
          from: r.from_addr ?? "", to: split(r.to_addr), cc: split(r.cc_addr), subject: r.subject ?? "", body: r.body_text ?? "",
          attachments: (r.atts ?? []).map((a) => ({ filename: a.f, text: a.t })), inReplyTo: /^\s*(re|fwd?)\s*:/i.test(r.subject ?? "") ? "x" : null,
        });
        await db.query("UPDATE emails SET classification=$2, direction=$3, confidence=$4, reasons=$5, refs=$6 WHERE gmail_msg_id=$1",
          [r.id, c.kind, c.direction, c.confidence, c.reasons.join("; "), JSON.stringify({ quote: c.quoteRefs, po: c.poRefs, pi: c.piRefs, invoice: c.invoiceRefs })]);
        n++;
      }
    }
    say("classification", `${n} emails re-read with the current rules`);
  }

  // 0b. billing system mail: tax invoices, ledgers -> invoices, companies, outstanding balances
  if (!mb) {
    const b = await processBilling(db, (d) => say("billing", d));
    void b;
  }

  // 1. one conversation = one client / one enquiry ------------------------------------------------------------
  await db.query(`
    WITH votes AS (SELECT thread_id, client_id, count(*) n FROM emails WHERE thread_id IS NOT NULL AND client_id IS NOT NULL GROUP BY 1,2),
    best AS (SELECT DISTINCT ON (thread_id) thread_id, client_id FROM votes ORDER BY thread_id, n DESC)
    UPDATE emails m SET client_id = b.client_id, matched_by = COALESCE(m.matched_by, 'thread')
    FROM best b WHERE m.thread_id = b.thread_id AND m.client_id IS NULL${MBm}`);
  await db.query(`
    WITH votes AS (SELECT thread_id, enquiry_id, count(*) n FROM emails WHERE thread_id IS NOT NULL AND enquiry_id IS NOT NULL GROUP BY 1,2),
    best AS (SELECT DISTINCT ON (thread_id) thread_id, enquiry_id FROM votes ORDER BY thread_id, n DESC)
    UPDATE emails m SET enquiry_id = b.enquiry_id, matched_by = COALESCE(m.matched_by, 'thread')
    FROM best b WHERE m.thread_id = b.thread_id AND m.enquiry_id IS NULL${MBm}`);
  say("conversations", "client and enquiry propagated across each email conversation");

  // 2. prospects: external senders of business mail with no client -> create a client for them --------------------
  const loose = (await db.query<{ from_addr: string; from_name: string | null; body_text: string | null; thread_id: string | null; id: string }>(
    `SELECT DISTINCT ON (lower(from_addr)) from_addr, from_name, body_text, thread_id, gmail_msg_id AS id
     FROM emails WHERE client_id IS NULL AND direction='in' AND classification IN ('enquiry','po','followup','regret','quotation')
       AND from_addr IS NOT NULL AND from_addr <> ''${MB} ORDER BY lower(from_addr), sent_at`)).rows;
  let newClients = 0;
  for (const r of loose) {
    const addr = r.from_addr.toLowerCase();
    const dom = addr.split("@")[1] ?? "";
    if (!dom || /ashokarolls\.com$/.test(dom)) continue;
    // already known by address or by company domain?
    const known = (await db.query<{ client_id: number }>("SELECT client_id FROM contacts WHERE lower(email)=$1 LIMIT 1", [addr])).rows[0]
      ?? (FREE.includes(dom) ? undefined : (await db.query<{ client_id: number }>("SELECT client_id FROM contacts WHERE lower(email) LIKE $1 LIMIT 1", [`%@${dom}`])).rows[0]);
    let clientId = known?.client_id;
    if (!clientId) {
      // company name: a signature line that looks like a company, else the domain
      const sig = (r.body_text ?? "").replace(/\r/g, "").split("\n").map((l) => l.trim()).filter(Boolean).slice(0, 80);
      const co = sig.find((l) => l.length > 6 && l.length < 70 && /\b(pvt|private|ltd|limited|llp|industries|mills?|papers?|boards?|packaging|enterprises?|corporation|corp|company|co\.|traders|engineering|works|international|exports?)\b/i.test(l) && !/@|www\.|http|^from:|^to:|^subject:/i.test(l));
      if (!co) continue; // no company name in the signature: a web domain or a person's name is not a client
      const name = co ? co.replace(/^[^A-Za-z0-9]+|[^A-Za-z0-9.)]+$/g, "").replace(/\s+/g, " ")
        : FREE.includes(dom) ? `Unknown — ${r.from_name ?? addr}` : dom.replace(/^www\./, "");
      const ex = (await db.query<{ id: number }>("SELECT id FROM clients WHERE lower(name)=lower($1)", [name])).rows[0];
      clientId = ex?.id ?? (await db.query<{ id: number }>(
        "INSERT INTO clients (name, customer_type, market_type) VALUES ($1,'New Prospect','Domestic') RETURNING id", [name])).rows[0].id;
      if (!ex) newClients++;
      await db.query("INSERT INTO contacts (client_id, name, email, is_primary) VALUES ($1,$2,$3,true)", [clientId, r.from_name, addr]);
    }
    await db.query(`UPDATE emails SET client_id=$1, matched_by=COALESCE(matched_by,'sender') WHERE client_id IS NULL AND lower(from_addr)=$2${MB}`, [clientId, addr]);
  }
  // conversations of those new clients
  await db.query(`
    WITH votes AS (SELECT thread_id, client_id, count(*) n FROM emails WHERE thread_id IS NOT NULL AND client_id IS NOT NULL GROUP BY 1,2),
    best AS (SELECT DISTINCT ON (thread_id) thread_id, client_id FROM votes ORDER BY thread_id, n DESC)
    UPDATE emails m SET client_id = b.client_id FROM best b WHERE m.thread_id = b.thread_id AND m.client_id IS NULL${MBm}`);
  say("prospects", `${newClients} new companies created from senders of business mail`);

  // 2b. a PO / proforma that arrived as a fresh mail: if the company has exactly ONE quoted enquiry it can belong to, link it there
  {
    const loosePo = (await db.query<{ id: string; client_id: number; kind: string; day: string }>(
      `SELECT gmail_msg_id AS id, client_id, classification AS kind, sent_at::date::text AS day FROM emails
       WHERE enquiry_id IS NULL AND client_id IS NOT NULL AND direction='in' AND classification IN ('po','pi')${MB} ORDER BY sent_at`)).rows;
    let linked = 0;
    for (const m of loosePo) {
      const cand = (await db.query<{ id: number }>(
        `SELECT e.id FROM enquiries e WHERE e.client_id=$1 AND e.duplicate_of IS NULL AND e.status <> 'lost'
           AND EXISTS (SELECT 1 FROM quotes q WHERE q.enquiry_id=e.id AND q.quote_date <= $2::date AND q.quote_date >= $2::date - 180)
           AND NOT EXISTS (SELECT 1 FROM ${m.kind === "po" ? "purchase_orders" : "proforma_invoices"} p WHERE p.enquiry_id=e.id)`, [m.client_id, m.day])).rows;
      if (cand.length === 1) {
        await db.query("UPDATE emails SET enquiry_id=$2, matched_by=COALESCE(matched_by,'only_open_quote') WHERE gmail_msg_id=$1", [m.id, cand[0].id]);
        linked++;
      }
    }
    say("orders-to-quotes", `${linked} POs / proformas linked to the one quoted enquiry they can belong to`);
  }

  // 3. conversations that are business but have no enquiry yet -> create the enquiry ------------------------------
  const threads = (await db.query<{
    thread_id: string; client_id: number; first_at: string; has_po: boolean; has_quote: boolean; quote_n: number; has_invoice: boolean; has_pi: boolean; has_regret: boolean;
  }>(`
    SELECT thread_id, max(client_id)::int AS client_id, min(sent_at)::text AS first_at,
           bool_or(classification='po') AS has_po,
           bool_or(classification IN ('quotation','revised_quotation') AND direction='out') AS has_quote,
           count(*) FILTER (WHERE classification IN ('quotation','revised_quotation') AND direction='out')::int AS quote_n,
           bool_or(classification='invoice' AND direction='out') AS has_invoice,
           bool_or(classification='pi') AS has_pi,
           bool_or(classification='regret') AS has_regret
    FROM emails
    WHERE thread_id IS NOT NULL AND client_id IS NOT NULL AND enquiry_id IS NULL AND direction <> 'internal'${MB}
    GROUP BY thread_id
    HAVING bool_or(classification = ANY($1::text[]))
        OR (bool_or(direction='out') AND bool_or(direction='in'))
    ORDER BY min(sent_at)`, [BUSINESS_KINDS])).rows;

  const managers = (await db.query<{ id: number; name: string }>("SELECT id, name FROM app_users WHERE active")).rows;
  const counters = new Map<string, number>();
  let created = 0;
  for (const t of threads) {
    const msgs = (await db.query<{ gmail_msg_id: string; sent_at: string; direction: string; classification: string | null; subject: string | null; body_text: string | null; from_name: string | null }>(
      "SELECT gmail_msg_id, sent_at::text, direction, classification, subject, body_text, from_name FROM emails WHERE thread_id=$1 ORDER BY sent_at", [t.thread_id])).rows;
    if (msgs.length === 0) continue;
    const first = msgs[0];
    const firstIn = msgs.find((m) => m.direction === "in") ?? first;
    const firstOut = msgs.find((m) => m.direction === "out");
    const when = new Date(first.sent_at);
    const fy = fyOf(when);
    if (!counters.has(fy)) {
      const c = (await db.query<{ n: number }>("SELECT COALESCE(max(substring(enquiry_no from '[0-9]+$')::int), 0)::int AS n FROM enquiries WHERE enquiry_no LIKE $1", [`AR/ENQ/${fy}/%`])).rows[0].n;
      counters.set(fy, c);
    }
    const n = (counters.get(fy) ?? 0) + 1;
    counters.set(fy, n);
    const no = `AR/ENQ/${fy}/${String(n).padStart(4, "0")}`;

    const text = `${firstIn.subject ?? ""}\n${(firstIn.body_text ?? "").slice(0, 2500)}`;
    const dm = text.match(/dia(?:meter)?\.?\s*[:\-]?\s*(\d{2,4})\s*(?:mm)?\s*(?:[x×*]|by)\s*(?:fl|face\s*length|length)?\.?\s*[:\-]?\s*(\d{3,5})/i);
    const stage = t.has_po ? "po" : t.has_invoice ? "invoiced" : t.has_pi ? "pi" : t.quote_n > 1 ? "revised" : t.has_quote ? "quoted" : "enquiry";
    const status = ["po", "pi", "invoiced"].includes(stage) ? "won" : t.has_regret && !t.has_po ? "lost" : "open";
    const finalStage = status === "lost" ? "lost" : stage;

    // sales manager: whose name closes the first outbound email
    let mgr: number | null = null;
    if (firstOut?.body_text) {
      const tail = firstOut.body_text.slice(-600).toLowerCase();
      const hit = managers.filter((m) => m.name.length > 4 && tail.includes(m.name.toLowerCase()));
      if (hit.length === 1) mgr = hit[0].id;
    }
    const subject = cleanSubject(first.subject ?? "(no subject)");
    const ins = await db.query<{ id: number }>(
      `INSERT INTO enquiries (enquiry_no, client_id, enquiry_date, received_at, source, enquiry_type, jobwork_types, subject, stage, status, sales_manager_id, legacy_ref, lost_reason)
       VALUES ($1,$2,$3::date,$4,'Email - ' || $13 || '@',$5,$6,$7,$8,$9,$10,$11,$12) RETURNING id`,
      [no, t.client_id, when.toISOString().slice(0, 10), when.toISOString(),
       isNewRoll(text) && !jobworkKinds(text) ? "new_roll" : jobworkKinds(text) ? "jobwork" : isNewRoll(text) ? "new_roll" : "jobwork",
       jobworkKinds(text), subject, finalStage, status, mgr, `thread:${t.thread_id}`, status === "lost" ? "Regret per email" : null, mb || "marketing"]);
    const eid = ins.rows[0].id;
    // the client's own number, whether a request was ever received, and the rolls as the mail and its drawings describe them
    const hasRequest = msgs.some((m) => m.direction === "in" && ["enquiry", "followup", "other"].includes(m.classification ?? ""));
    await db.query("UPDATE enquiries SET client_ref=$2, no_enquiry_on_file=$3 WHERE id=$1", [eid, refLabel(firstIn.subject), t.has_quote && !hasRequest]);
    const att = (await db.query<{ filename: string }>(
      "SELECT a.filename FROM email_attachments a JOIN emails x ON x.gmail_msg_id=a.email_key WHERE x.thread_id=$1 AND x.direction='in' ORDER BY a.id", [t.thread_id])).rows;
    const made = await readRollsInto(eid, firstIn.subject, firstIn.body_text, att);
    if (!made && dm) await db.query("INSERT INTO enquiry_rolls (enquiry_id, line_no, qty, dia, fl) VALUES ($1,1,1,$2,$3)", [eid, parseFloat(dm[1]), parseFloat(dm[2])]);
    await db.query("UPDATE emails SET enquiry_id=$1, matched_by=COALESCE(matched_by,'new_thread_enquiry') WHERE thread_id=$2 AND enquiry_id IS NULL", [eid, t.thread_id]);
    created++;
  }
  say("enquiries", `${created} enquiries created from conversations that had none`);

  // 4. quotations: parse every outbound quotation PDF that is not yet a quote record --------------------------------
  const pdfs = (await db.query<{ att_id: number; email_key: string; enquiry_id: number; sent_at: string; text_content: string; saved_path: string }>(`
    SELECT a.id AS att_id, a.email_key, m.enquiry_id, m.sent_at::text, a.text_content, a.saved_path
    FROM email_attachments a JOIN emails m ON m.gmail_msg_id = a.email_key
    WHERE m.enquiry_id IS NOT NULL AND m.direction='out' AND a.text_content ~ 'ARLLP\\s?/' AND a.text_content ~* 'Price in Rs'${MBm}
    ORDER BY m.sent_at`)).rows;
  let newQuotes = 0;
  for (const a of pdfs) {
    const q = parseQuoteText(a.text_content);
    if (!q.quoteNo || q.items.length === 0) continue;
    const total = q.items.reduce((s, i) => s + i.qty * i.price, 0);
    const dup = await db.query("SELECT 1 FROM quotes WHERE quote_no=$1 AND abs(subtotal - $2) < 1 AND enquiry_id=$3", [q.quoteNo, total, a.enquiry_id]);
    if (dup.rows.length) continue;
    const r = (await db.query<{ r: number | null }>("SELECT max(revision) AS r FROM quotes WHERE quote_no=$1", [q.quoteNo])).rows[0].r;
    const revision = r === null || r === undefined ? 0 : r + 1;
    const ins = await db.query<{ id: number }>(
      `INSERT INTO quotes (quote_no, enquiry_id, revision, quote_date, status, subtotal, gst_pct, validity, delivery, rate_terms, payment_terms, sent_at, pdf_url)
       VALUES ($1,$2,$3,COALESCE($4::date,$5::date),'sent',$6,18,$7,$8,$9,$10,$5::timestamptz,$11) ON CONFLICT (quote_no, revision) DO NOTHING RETURNING id`,
      [q.quoteNo, a.enquiry_id, revision, q.date, a.sent_at, total, q.validity, q.delivery, q.rate, q.payment, a.saved_path]);
    if (ins.rows[0]) {
      let ln = 1;
      for (const it of q.items) await db.query("INSERT INTO quote_lines (quote_id,line_no,description,qty,unit_price) VALUES ($1,$2,$3,$4,$5)", [ins.rows[0].id, ln++, (q.desc ?? "Item").slice(0, 700), it.qty, it.price]);
      newQuotes++;
    }
  }
  say("quotations", `${newQuotes} quotations added from PDF attachments`);

  // 5. orders / proformas / invoices from the emails now linked to an enquiry ---------------------------------------
  const docsMail = (await db.query<{ kind: string; enquiry_id: number; sent_at: string; refs: { po?: string[]; pi?: string[]; invoice?: string[] } | null; body_text: string | null; saved: string | null; att_text: string | null }>(`
    SELECT m.classification AS kind, m.enquiry_id, m.sent_at::text, m.refs, m.body_text,
           (SELECT saved_path FROM email_attachments a WHERE a.email_key=m.gmail_msg_id ORDER BY a.id LIMIT 1) AS saved,
           (SELECT string_agg(left(text_content, 3000), E'\\n') FROM email_attachments a WHERE a.email_key=m.gmail_msg_id) AS att_text
    FROM emails m WHERE m.enquiry_id IS NOT NULL AND m.classification IN ('po','pi','invoice')${MBm} ORDER BY m.sent_at`)).rows;
  let po = 0, pi = 0, inv = 0;
  for (const d of docsMail) {
    const full = `${(d.body_text ?? "").slice(0, 2500)}\n${d.att_text ?? ""}`;
    const am = full.match(/(?:grand\s+total|total\s+amount|invoice\s+value|net\s+amount|order\s+value|po\s+value|value|total|amount)[^0-9\n]{0,25}(?:rs\.?|₹|inr)?\s*([\d,]{4,}(?:\.\d+)?)/i);
    const amount = am ? parseFloat(am[1].replace(/,/g, "")) : null;
    const day = d.sent_at.slice(0, 10);
    if (d.kind === "po") {
      const no = d.refs?.po?.[0] ?? null;
      if (!(await db.query("SELECT 1 FROM purchase_orders WHERE enquiry_id=$1 AND COALESCE(po_no,'')=COALESCE($2,'')", [d.enquiry_id, no])).rows.length) {
        await db.query("INSERT INTO purchase_orders (enquiry_id, po_no, po_date, value, pdf_url) VALUES ($1,$2,$3::date,$4,$5)", [d.enquiry_id, no, day, amount, d.saved]); po++;
      }
    } else if (d.kind === "pi") {
      const no = d.refs?.pi?.[0] ?? null;
      if (!(await db.query("SELECT 1 FROM proforma_invoices WHERE enquiry_id=$1 AND COALESCE(pi_no,'')=COALESCE($2,'')", [d.enquiry_id, no])).rows.length) {
        await db.query("INSERT INTO proforma_invoices (enquiry_id, pi_no, pi_date, amount, pdf_url) VALUES ($1,$2,$3::date,$4,$5)", [d.enquiry_id, no, day, amount, d.saved]); pi++;
      }
    } else {
      const no = d.refs?.invoice?.[0] ?? null;
      if (!(await db.query("SELECT 1 FROM invoices WHERE enquiry_id=$1 AND COALESCE(invoice_no,'')=COALESCE($2,'')", [d.enquiry_id, no])).rows.length) {
        await db.query("INSERT INTO invoices (enquiry_id, invoice_no, invoice_date, amount, pdf_url) VALUES ($1,$2,$3::date,$4,$5)", [d.enquiry_id, no, day, amount, d.saved]); inv++;
      }
    }
  }
  say("orders", `${po} POs, ${pi} proformas, ${inv} invoices recorded`);

  // 6. stage from the evidence (never moves an enquiry backwards) ----------------------------------------------------
  await db.query(`
    UPDATE enquiries e SET stage = s.stage, status = CASE WHEN s.stage IN ('po','pi','invoiced','paid') THEN 'won' ELSE e.status END
    FROM (
      SELECT e2.id,
        CASE WHEN EXISTS (SELECT 1 FROM payments p WHERE p.enquiry_id=e2.id) AND EXISTS (SELECT 1 FROM invoices i WHERE i.enquiry_id=e2.id) THEN 'paid'
             WHEN EXISTS (SELECT 1 FROM invoices i WHERE i.enquiry_id=e2.id) THEN 'invoiced'
             WHEN EXISTS (SELECT 1 FROM proforma_invoices p WHERE p.enquiry_id=e2.id) THEN 'pi'
             WHEN EXISTS (SELECT 1 FROM purchase_orders p WHERE p.enquiry_id=e2.id) THEN 'po'
             WHEN (SELECT count(*) FROM quotes q WHERE q.enquiry_id=e2.id) > 1 THEN 'revised'
             WHEN EXISTS (SELECT 1 FROM quotes q WHERE q.enquiry_id=e2.id) THEN 'quoted'
             ELSE 'enquiry' END AS stage
      FROM enquiries e2 WHERE e2.status <> 'lost') s
    WHERE e.id = s.id AND array_position(ARRAY['enquiry','quoted','revised','po','pi','invoiced','paid'], s.stage)
                         > array_position(ARRAY['enquiry','quoted','revised','po','pi','invoiced','paid'], e.stage)`);
  say("stages", "enquiry stages brought in line with the quotes, POs and invoices found");

  // 7. review queue: only business mail that still has no client --------------------------------------------------------
  await db.query(`UPDATE emails SET needs_review = (client_id IS NULL AND direction='in' AND classification IN ('enquiry','po','quotation','pi','invoice','regret'))`);
  const left = (await db.query<{ n: number }>("SELECT count(*)::int AS n FROM emails WHERE needs_review")).rows[0].n;
  say("review", `${left} emails genuinely unclear`);
  return { created, newQuotes, po, pi, inv, newClients, left };
}

export { normQuoteRef };
