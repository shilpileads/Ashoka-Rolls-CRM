import { BIZ_KINDS, REVIEW_KINDS, businessSubject, emailOf, junkSender, junkSubject, quickHeader } from "./business";
import { mergeEnquiryRows } from "../enquiryMerge";
import { refKeys, refLabel } from "../clientRef";
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { simpleParser, type AddressObject, type ParsedMail } from "mailparser";
import { getDb } from "../db";
import { tidyDescription } from "../tidyDesc";
import { classify, domainKey, isOwn, normQuoteRef, type Classified } from "./classify";
import { extractText, kindFromFilename } from "./extract";
import { readMbox } from "./mbox";

export const DATA_DIR = path.resolve(process.cwd(), "..", "data");
export const MAIL_DIR = path.join(DATA_DIR, "mail");
const ATT_DIR = path.join(DATA_DIR, "attachments");

export interface IngestStatus {
  running: boolean; file: string | null; mailbox: string | null;
  bytesDone: number; bytesTotal: number; processed: number; skipped: number; errors: number;
  newEnquiries: number; newClients: number; newQuotes: number; matched: number; review: number;
  filtered: number; copies: number; byKind: Record<string, number>; startedAt: number | null; finishedAt: number | null; lastError: string | null; current: string | null;
}
const blank = (): IngestStatus => ({
  running: false, file: null, mailbox: null, bytesDone: 0, bytesTotal: 0, processed: 0, skipped: 0, errors: 0,
  newEnquiries: 0, newClients: 0, newQuotes: 0, matched: 0, review: 0, filtered: 0, copies: 0, byKind: {}, startedAt: null, finishedAt: null, lastError: null, current: null,
});
type G = typeof globalThis & { __ingest?: IngestStatus; __ingestStop?: boolean; __confirmEnquiries?: boolean };
/** Live mail: new enquiry mails are NOT turned into enquiries by themselves; they wait in the "New enquiries" box for one click. */
export const setConfirmEnquiries = (v: boolean) => { (globalThis as G).__confirmEnquiries = v; };
const g = globalThis as G;
export const ingestStatus = (): IngestStatus => (g.__ingest ??= blank());
export const stopIngest = () => { g.__ingestStop = true; };

const STATUS_FILE = path.join(DATA_DIR, "ingest-status.json");
let lastFlush = 0;
function flush(force = false) {
  const now = Date.now();
  if (!force && now - lastFlush < 1500) return;
  lastFlush = now;
  try { fs.writeFileSync(STATUS_FILE, JSON.stringify({ ...ingestStatus(), writtenAt: now })); } catch { /* ignore */ }
}
export function readStatusFile(): (IngestStatus & { writtenAt: number }) | null {
  try { return JSON.parse(fs.readFileSync(STATUS_FILE, "utf8")); } catch { return null; }
}

const htmlToText = (h: string) =>
  h.replace(/<style[\s\S]*?<\/style>|<script[\s\S]*?<\/script>/gi, " ").replace(/<br\s*\/?>|<\/p>|<\/div>|<\/tr>/gi, "\n")
    .replace(/<[^>]+>/g, " ").replace(/&nbsp;/g, " ").replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/[ \t]+/g, " ").replace(/\n\s*\n+/g, "\n").trim();

const addrs = (a: AddressObject | AddressObject[] | undefined): string[] =>
  a ? (Array.isArray(a) ? a : [a]).flatMap((x) => x.value.map((v) => (v.address ?? "").toLowerCase()).filter(Boolean)) : [];

const nameMap = (m: ParsedMail): Record<string, string> => {
  const out: Record<string, string> = {};
  for (const grp of [m.from, m.to, m.cc, m.replyTo]) {
    if (!grp) continue;
    for (const a of Array.isArray(grp) ? grp : [grp]) for (const v of a.value) if (v.address && v.name) out[v.address.toLowerCase()] = v.name;
  }
  return out;
};

const hex = (dec: string) => { try { return BigInt(dec).toString(16); } catch { return null; } };
const sha1 = (b: Buffer) => crypto.createHash("sha1").update(b).digest("hex");
const safe = (s: string) => s.replace(/[^A-Za-z0-9._-]+/g, "_").slice(0, 80);

/** Pulls items out of the text of an Ashoka quotation PDF. */
export function parseQuoteText(t: string) {
  const no = t.match(/ARLLP\s?\/\s?[A-Z0-9&\-]+\s?\/\s?\d{4}\s?-\s?\d{2,4}\s?\/\s?M\s?-?\s?\d{1,4}/i)?.[0];
  const d = t.match(/Dated\s*[:\-]?\s*(\d{1,2})[.\/-](\d{1,2})[.\/-](\d{2,4})/i);
  const date = d ? `${d[3].length === 2 ? "20" + d[3] : d[3]}-${d[2].padStart(2, "0")}-${d[1].padStart(2, "0")}` : null;
  const items = [...t.matchAll(/(\d{1,3})\s*([\d,]{4,})\s*\/-\s*Each/gi)].map((m) => ({ qty: parseInt(m[1], 10), price: parseFloat(m[2].replace(/,/g, "")) }));
  const head = t.indexOf("Price in Rs");
  const tail = t.search(/Term\s*&\s*Conditions|Terms\s*&\s*Conditions/i);
  const desc = head >= 0 ? t.slice(head + 11, tail > head ? tail : head + 900).replace(/\s+/g, " ").trim().slice(0, 700) : null;
  const val = (k: string) => t.match(new RegExp(k + "\\s*:\\s*([^\\r\\n]{3,160})", "i"))?.[1]?.trim() ?? null;
  return { quoteNo: no ? normQuoteRef(no) : null, date, items, desc: desc ? tidyDescription(desc) : desc, validity: val("Validity"), delivery: val("Delivery"), rate: val("Rate"), payment: val("Payment") };
}

export interface IngestOpts { business?: boolean }
export async function startIngest(file: string, mailbox: string, opts: IngestOpts = {}): Promise<void> {
  const st = ingestStatus();
  if (st.running) throw new Error("An ingest is already running");
  if (!fs.existsSync(file)) throw new Error(`File not found: ${file}`);
  Object.assign(st, blank(), { running: true, file, mailbox, bytesTotal: fs.statSync(file).size, startedAt: Date.now() });
  g.__ingestStop = false;
  void run(file, mailbox, opts).catch((e) => { st.lastError = String(e); }).finally(() => { st.running = false; st.finishedAt = Date.now(); });
}

async function run(file: string, mailbox: string, opts: IngestOpts = {}) {
  const st = ingestStatus();
  const db = await getDb();
  fs.mkdirSync(ATT_DIR, { recursive: true });
  if (opts.business) setConfirmEnquiries(true); // an old mailbox never creates enquiries by itself

  // addresses and domains whose mail never enters the app (vendors we buy from, our group companies' own mailboxes)
  await db.query("CREATE TABLE IF NOT EXISTS mail_block (pattern text PRIMARY KEY, reason text, added_at timestamptz DEFAULT now())");
  const blockList = (await db.query<{ pattern: string }>("SELECT lower(pattern) AS pattern FROM mail_block")).rows.map((r) => r.pattern);
  const blocked = (a: string) => /ashokapulp/i.test(a) || blockList.some((b) => (b.includes("@") ? a === b : a.endsWith("@" + b) || a.endsWith("." + b)));

  // ---- lookup caches -------------------------------------------------------
  const contactMap = new Map<string, number>();     // email -> client_id
  const domainMap = new Map<string, number>();      // domain -> client_id (-1 = ambiguous)
  const clientNameMap: { id: number; key: string }[] = [];
  const threadMap = new Map<string, { enquiry: number | null; client: number | null }>();
  const legacyThread = new Map<string, number>();   // hex thread id found in master email links -> enquiry
  const quoteMap = new Map<string, { enquiry: number; client: number }>();

  for (const r of (await db.query<{ email: string; client_id: number }>("SELECT lower(email) AS email, client_id FROM contacts WHERE email IS NOT NULL AND email<>'' AND COALESCE(designation,'') !~* '(^|[^a-z])agent([^a-z]|$)'")).rows) {
    contactMap.set(r.email, r.client_id);
    const d = domainKey(r.email);
    if (d) domainMap.set(d, domainMap.has(d) && domainMap.get(d) !== r.client_id ? -1 : r.client_id);
  }
  for (const r of (await db.query<{ id: number; name: string }>("SELECT id, name FROM clients WHERE name NOT LIKE 'Unknown%' AND name NOT ILIKE 'ashoka%'")).rows) { // our own signature mentions the sister concern "Ashoka ...": never match mail by that name
    const key = r.name.toLowerCase().replace(/\b(pvt|private|ltd|limited|llp|co|company|industries|the)\b|[.,()&]/g, " ").replace(/\s+/g, " ").trim();
    if (key.length >= 6) clientNameMap.push({ id: r.id, key });
  }
  for (const r of (await db.query<{ id: number; email_link: string }>("SELECT id, email_link FROM enquiries WHERE email_link IS NOT NULL")).rows) {
    const m = r.email_link.match(/#(?:all|inbox|sent|label\/[^/]+)\/([0-9a-f]{12,20})/i);
    if (m) legacyThread.set(m[1].toLowerCase(), r.id);
  }
  for (const r of (await db.query<{ id: number; quote_no: string; enquiry_id: number; client_id: number }>(
    "SELECT q.id, q.quote_no, q.enquiry_id, e.client_id FROM quotes q JOIN enquiries e ON e.id=q.enquiry_id")).rows) {
    quoteMap.set(normQuoteRef(r.quote_no), { enquiry: r.enquiry_id, client: r.client_id });
  }
  for (const r of (await db.query<{ thread_id: string; enquiry_id: number | null; client_id: number | null }>(
    "SELECT thread_id, max(enquiry_id) AS enquiry_id, max(client_id) AS client_id FROM emails WHERE thread_id IS NOT NULL GROUP BY thread_id")).rows) {
    threadMap.set(r.thread_id, { enquiry: r.enquiry_id, client: r.client_id });
  }

  const fyOf = (d: Date) => { const y = d.getFullYear(); const s = d.getMonth() >= 3 ? y : y - 1; return `${s}-${String((s + 1) % 100).padStart(2, "0")}`; };
  const quoteByNumber = (ref: string) => {
    const hit = quoteMap.get(ref);
    if (hit) return hit;
    const m = ref.match(/(\d{4}-\d{2,4})\/M(\d+)$/);
    if (!m) return undefined;
    for (const [k, v] of quoteMap) if (k.endsWith(`/${m[1]}/M${m[2]}`)) return v;
    return undefined;
  };

  // ---- main loop ----------------------------------------------------------
  for await (const raw of readMbox(file, (n) => { st.bytesDone = n; })) {
    if (g.__ingestStop) { st.lastError = "Stopped by user"; break; }
    st.bytesDone = Math.min(st.bytesTotal, st.bytesDone);
    try {
      const headMid = /^Message-ID:\s*<([^>]+)>/im.exec(raw.subarray(0, 12288).toString("latin1"));
      if (headMid) {
        const k = "mid:" + headMid[1].replace(/\s+/g, "");
        const have = (await db.query<{ from_name: string | null; names: unknown }>("SELECT from_name, names FROM emails WHERE gmail_msg_id=$1", [k])).rows[0];
        if (have) {
          if (have.names === null || have.names === undefined) {
            // stored before display names were captured: read just the header block to fill them in
            const cut = raw.indexOf("\n\n");
            const hdr = raw.subarray(0, cut > 0 ? cut : Math.min(raw.length, 12288));
            try {
              const hm = await simpleParser(Buffer.concat([hdr, Buffer.from("\n\n")]));
              const nm = nameMap(hm);
              await db.query("UPDATE emails SET from_name=$2, names=$3 WHERE gmail_msg_id=$1", [k, hm.from?.value[0]?.name ?? null, JSON.stringify(nm)]);
            } catch { /* leave as is */ }
          }
          st.skipped++; flush(); continue;
        }
      }
      // business-only reading: cheap checks on the header first, so junk is never even parsed
      if (opts.business) {
        const q = quickHeader(raw);
        const fa = emailOf(q.from);
        const own = isOwn(fa);
        const dk = domainKey(fa);
        const known = !own && (contactMap.has(fa) || (dk ? (domainMap.get(dk) ?? 0) > 0 : false));
        if ((!own && junkSender(fa)) || ((own || !known) && (junkSubject(q.subject) || !businessSubject(q.subject)))) { st.filtered++; flush(); continue; }
      }
      const mail: ParsedMail = await simpleParser(raw);
      const midRaw = (mail.messageId ?? "").replace(/[<>\s]/g, "");
      const key = "mid:" + (midRaw || sha1(raw));
      const exists = await db.query("SELECT 1 FROM emails WHERE gmail_msg_id=$1", [key]);
      if (exists.rows.length) { st.skipped++; continue; }

      const from = addrs(mail.from)[0] ?? "";
      const to = addrs(mail.to), cc = addrs(mail.cc);
      const date = mail.date ?? new Date();
      const subject = mail.subject ?? "";
      const body = (mail.text && mail.text.trim()) || (typeof mail.html === "string" ? htmlToText(mail.html) : "");
      const labels = String(mail.headers.get("x-gmail-labels") ?? "");
      const thrDec = String(mail.headers.get("x-gm-thrid") ?? "");
      const threadId = thrDec ? "t:" + thrDec : (mail.inReplyTo ? "r:" + String(mail.inReplyTo).replace(/[<>\s]/g, "") : null);
      const threadHex = thrDec ? hex(thrDec) : null;
      st.current = subject.slice(0, 80);

      // attachments: save + extract text
      const atts: { filename: string; mime: string; size: number; sha: string; text: string; saved: string; kind: string }[] = [];
      for (const a of mail.attachments ?? []) {
        const filename = a.filename ?? "attachment";
        if (a.contentDisposition === "inline" && a.size < 6000 && a.contentType.startsWith("image/")) continue;
        const buf = a.content as Buffer;
        const sha = sha1(buf);
        const dir = path.join(ATT_DIR, `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}`);
        fs.mkdirSync(dir, { recursive: true });
        const saved = path.join(dir, `${sha.slice(0, 8)}_${safe(filename)}`);
        if (!fs.existsSync(saved)) fs.writeFileSync(saved, buf);
        const prev = await db.query<{ text_content: string | null }>("SELECT text_content FROM email_attachments WHERE sha1=$1 LIMIT 1", [sha]);
        const text = prev.rows[0]?.text_content ?? (await extractText(filename, a.contentType, buf));
        atts.push({ filename, mime: a.contentType, size: a.size, sha, text, saved, kind: kindFromFilename(filename) });
      }

      // a forwarded copy of something already stored: same subject within a week and the same attached files
      if (opts.business && atts.length) {
        const ns = subject.toLowerCase().replace(/^((re|fwd?|fw)[: ]+)+/i, "");
        const dup = await db.query(
          `SELECT 1 FROM email_attachments a JOIN emails e ON e.gmail_msg_id=a.email_key
           WHERE a.sha1 = ANY($1::text[]) AND lower(regexp_replace(COALESCE(e.subject,''), '^((re|fwd?|fw)[: ]+)+', '', 'i')) = $2
             AND abs(extract(epoch from e.sent_at) - $3) < 604800 LIMIT 1`, [atts.map((x) => x.sha), ns, date.getTime() / 1000]);
        if (dup.rows.length) { st.copies++; flush(); continue; }
      }

      const c: Classified = classify({
        from, to, cc, subject, body, attachments: atts.map((x) => ({ filename: x.filename, text: x.text })), inReplyTo: mail.inReplyTo ?? null,
      });

      // ---- match to enquiry / client ---------------------------------------
      let enquiryId: number | null = null, clientId: number | null = null, matchedBy: string | null = null;
      // the company the sender / recipient address belongs to: a quotation number that only matches by its running number
      // (M070 ...) must never pull the mail onto a different company's enquiry
      let addrClient: number | null = null;
      for (const a of (c.direction === "out" ? [...to, ...cc] : [from, ...cc]).filter((x) => x && !isOwn(x))) {
        const dk = domainKey(a);
        const id = contactMap.get(a) ?? (dk ? domainMap.get(dk) : undefined);
        if (id && id > 0) { addrClient = id; break; }
      }
      for (const ref of c.quoteRefs) {
        const exact = quoteMap.get(ref);
        const h = exact ?? quoteByNumber(ref);
        if (h && (exact || (addrClient !== null && addrClient === h.client))) { enquiryId = h.enquiry; clientId = h.client; matchedBy = "quote_no"; break; }
      }
      if (!matchedBy && threadHex && legacyThread.has(threadHex)) {
        enquiryId = legacyThread.get(threadHex)!;
        clientId = (await db.query<{ client_id: number }>("SELECT client_id FROM enquiries WHERE id=$1", [enquiryId])).rows[0]?.client_id ?? null;
        matchedBy = "master_link";
      }
      if (!matchedBy && threadId && threadMap.has(threadId)) {
        const t = threadMap.get(threadId)!;
        if (t.enquiry || t.client) { enquiryId = t.enquiry; clientId = t.client; matchedBy = "thread"; }
      }
      const external = (c.direction === "out" ? [...to, ...cc] : [from, ...cc]).filter((a) => a && !isOwn(a));
      // every outside person on this mail is a blocked party (a supplier, or one of our own group mailboxes): not our business, never stored
      if (external.length && external.every(blocked)) { st.filtered++; flush(); continue; }
      if (!matchedBy) {
        for (const a of external) { const id = contactMap.get(a); if (id) { clientId = id; matchedBy = "contact_email"; break; } }
      }
      if (!matchedBy) {
        for (const a of external) { const d = domainKey(a); const id = d ? domainMap.get(d) : undefined; if (id && id > 0) { clientId = id; matchedBy = "domain"; break; } }
      }
      if (!matchedBy) {
        const hay = (subject + " " + body.slice(0, 1500)).toLowerCase().replace(/[.,()&]/g, " ").replace(/\s+/g, " ");
        const hit = clientNameMap.find((x) => hay.includes(x.key));
        if (hit) { clientId = hit.id; matchedBy = "client_name"; }
      }

      // new prospect client for an unknown external sender who is clearly enquiring
      let needsReview = false;
      // a bare web domain is not a company: such mail stays unmatched for review instead of becoming a client
      if (!clientId && c.kind === "enquiry" && from) needsReview = true;
      if (false as boolean && !clientId && c.kind === "enquiry" && from) {
        const dom = domainKey(from);
        const name = (dom ?? from).replace(/^www\./, "");
        const ex = await db.query<{ id: number }>("SELECT id FROM clients WHERE lower(name)=lower($1)", [name]);
        clientId = ex.rows[0]?.id ?? (await db.query<{ id: number }>(
          "INSERT INTO clients (name, customer_type, market_type) VALUES ($1,'New Prospect','Domestic') RETURNING id", [name])).rows[0].id;
        if (!ex.rows[0]) st.newClients++;
        const dn = mail.from?.value[0]?.name ?? null;
        await db.query("INSERT INTO contacts (client_id, name, email, is_primary) VALUES ($1,$2,$3,true)", [clientId, dn, from]);
        contactMap.set(from, clientId);
        if (dom) domainMap.set(dom, clientId);
        matchedBy = "new_prospect"; needsReview = true;
      }

      // link to / create enquiry
      if (clientId && !enquiryId) {
        // never make an enquiry from a mail that only matched a company by a word in its name, or from a mailer / alert / bill instruction
        const noise = /(bill for .* send to|ledger statement|expo\b|exhibition|webinar|summit|conference|visiting us|slots available|special rate|cibil|alert|newsletter|unsubscribe|booth|paperex|propaper|drupa|printpack)/i.test(subject)
          || /(noreply|no-reply|alert@|news@|newsletter|edm|mailchimp|brevo|sendgrid|campaign)/i.test(from);
        if (c.kind === "enquiry" && c.direction === "in" && !g.__confirmEnquiries && matchedBy !== "client_name" && !noise) {
          const m = (subject + "\n" + body).match(/dia(?:meter)?\.?\s*[:\-]?\s*(\d{2,4})\s*(?:mm)?\s*(?:[x×*]|by)\s*(?:fl|face\s*length|length)?\.?\s*[:\-]?\s*(\d{3,5})/i);
          const fy = fyOf(date);
          const cnt = await db.query<{ n: number }>("SELECT COALESCE(max(substring(enquiry_no from '[0-9]+$')::int), 0)::int AS n FROM enquiries WHERE enquiry_no LIKE $1", [`AR/ENQ/${fy}/%`]);
          const no = `AR/ENQ/${fy}/${String((cnt.rows[0]?.n ?? 0) + 1).padStart(4, "0")}`;
          const e = await db.query<{ id: number }>(
            `INSERT INTO enquiries (enquiry_no, client_id, enquiry_date, received_at, source, enquiry_type, subject, stage, status, legacy_ref)
             VALUES ($1,$2,$3::date,$4,$5,$6,$7,'enquiry','open',$8) RETURNING id`,
            [no, clientId, date.toISOString().slice(0, 10), date.toISOString(), `Email - ${mailbox}@`,
             /new\s+(?:roll|roller)|manufactur|fabricat|supply\s+of/i.test(subject + body.slice(0, 800)) ? "new_roll" : "jobwork",
             subject.slice(0, 300), `mail:${key}`]);
          enquiryId = e.rows[0].id; st.newEnquiries++;
          if (m) await db.query("INSERT INTO enquiry_rolls (enquiry_id,line_no,qty,dia,fl) VALUES ($1,1,1,$2,$3)", [enquiryId, parseFloat(m[1]), parseFloat(m[2])]);
          await db.query("INSERT INTO activity (enquiry_id, action, detail) VALUES ($1,'Enquiry created from email',$2)", [enquiryId, subject.slice(0, 120)]);
          matchedBy = matchedBy ?? "new_enquiry";
        } else if (!g.__confirmEnquiries /* manual mode: the person files the mail by moving it into a label */ && ["quotation", "revised_quotation", "po", "pi", "invoice", "payment", "regret", "followup"].includes(c.kind)) {
          // the client's own request number in the subject decides which enquiry this belongs to; "latest enquiry" is only the fallback
          const keys = refKeys(subject);
          const byRef = keys.length
            ? await db.query<{ id: number }>(
                "SELECT id FROM enquiries WHERE client_id=$1 AND duplicate_of IS NULL AND client_ref IS NOT NULL AND lower(client_ref) LIKE ANY($2::text[]) ORDER BY enquiry_date DESC, id DESC LIMIT 1",
                [clientId, keys.map((k) => `%${k}%`)])
            : { rows: [] as { id: number }[] };
          // a client mail that carries a request number we have never seen is a NEW request from that company, not a reply on its latest enquiry
          const newRequest = keys.length > 0 && !byRef.rows[0] && c.direction === "in" && ["followup", "enquiry", "other"].includes(c.kind) && !/^\s*(re|fwd?)\s*:/i.test(subject);
          const e = byRef.rows[0] ? byRef : newRequest ? { rows: [] as { id: number }[] } : await db.query<{ id: number }>(
            "SELECT id FROM enquiries WHERE client_id=$1 AND duplicate_of IS NULL AND enquiry_date <= $2::date + 3 ORDER BY enquiry_date DESC, id DESC LIMIT 1", [clientId, date.toISOString().slice(0, 10)]);
          if (e.rows[0]) { enquiryId = e.rows[0].id; matchedBy = (matchedBy ?? "") + "+latest_enquiry"; } else needsReview = true;
        }
      }
      if (!clientId && !["internal", "vendor", "other"].includes(c.kind)) needsReview = true;
      if (c.confidence < 0.5 && c.kind !== "other" && c.kind !== "vendor" && c.kind !== "internal") needsReview = true;

      // business-only: keep requests, quotations, POs, proformas, invoices, payments, and anything that belongs to an enquiry we already have
      if (opts.business && (c.kind === "internal" || (!BIZ_KINDS.has(c.kind) && !enquiryId))) { st.filtered++; flush(); continue; }

      // quotation PDFs -> structured quote rows
      if (enquiryId && !g.__confirmEnquiries && (c.kind === "quotation" || c.kind === "revised_quotation") && c.direction === "out") {
        for (const a of atts.filter((x) => /pdf/i.test(x.mime) && /ARLLP|Quotation/i.test(x.text))) {
          const q = parseQuoteText(a.text);
          if (!q.quoteNo || q.items.length === 0) continue;
          // a quotation we already have (same number, same company) that goes out again, e.g. re-sent on the client's new mail: it belongs to the ORIGINAL enquiry,
          // and the enquiry the client's new mail started (nothing else on it) is folded into that one, so it never counts as a second enquiry
          const orig = (await db.query<{ enquiry_id: number }>("SELECT q2.enquiry_id FROM quotes q2 JOIN enquiries e2 ON e2.id=q2.enquiry_id WHERE q2.quote_no=$1 AND NOT q2.is_test AND e2.client_id=$2 ORDER BY q2.revision, q2.id LIMIT 1", [q.quoteNo, clientId])).rows[0];
          if (orig && orig.enquiry_id !== enquiryId) {
            const fromE = enquiryId as number;
            const own = (await db.query<{ q: number; p: number; i: number; lr: string | null }>("SELECT (SELECT count(*) FROM quotes WHERE enquiry_id=$1)::int AS q, (SELECT count(*) FROM purchase_orders WHERE enquiry_id=$1)::int AS p, (SELECT count(*) FROM invoices WHERE enquiry_id=$1)::int AS i, (SELECT legacy_ref FROM enquiries WHERE id=$1) AS lr", [fromE])).rows[0];
            enquiryId = orig.enquiry_id;
            if (own && own.q === 0 && own.p === 0 && own.i === 0 && String(own.lr ?? "").startsWith("mail:")) await mergeEnquiryRows(db as never, fromE, enquiryId, { dropSourceRolls: true });
          }
          const dup = await db.query("SELECT 1 FROM quotes WHERE enquiry_id=$1 AND quote_no=$2 AND quote_date=COALESCE($3::date, quote_date) AND abs(subtotal - $4) < 1", [enquiryId, q.quoteNo, q.date, q.items.reduce((s, i) => s + i.qty * i.price, 0)]);
          if (dup.rows.length) continue;
          const rev = (await db.query<{ r: number | null }>("SELECT max(revision) AS r FROM quotes WHERE quote_no=$1", [q.quoteNo])).rows[0].r;
          const revision = rev === null || rev === undefined ? 0 : rev + 1;
          const ins = await db.query<{ id: number }>(
            `INSERT INTO quotes (quote_no, enquiry_id, revision, quote_date, status, subtotal, gst_pct, validity, delivery, rate_terms, payment_terms, sent_at, pdf_url)
             VALUES ($1,$2,$3,COALESCE($4::date,$5::date),'sent',$6,18,$7,$8,$9,$10,$11,$12) ON CONFLICT (quote_no, revision) DO NOTHING RETURNING id`,
            [q.quoteNo, enquiryId, revision, q.date, date.toISOString().slice(0, 10), q.items.reduce((s, i) => s + i.qty * i.price, 0),
             q.validity, q.delivery, q.rate, q.payment, date.toISOString(), a.saved]);
          if (ins.rows[0]) {
            let n = 1;
            for (const it of q.items) await db.query("INSERT INTO quote_lines (quote_id,line_no,description,qty,unit_price) VALUES ($1,$2,$3,$4,$5)",
              [ins.rows[0].id, n++, (q.desc ?? "Item").slice(0, 700), it.qty, it.price]);
            quoteMap.set(q.quoteNo, { enquiry: enquiryId, client: clientId! });
            st.newQuotes++;
            await db.query("UPDATE enquiries SET stage=CASE WHEN stage IN ('enquiry') THEN $2 ELSE stage END WHERE id=$1", [enquiryId, revision > 0 ? "revised" : "quoted"]);
          }
        }
      }

      // PO / PI / invoice emails -> order-trail records (numbers + amounts read from the text)
      if (enquiryId && !g.__confirmEnquiries && ["po", "pi", "invoice"].includes(c.kind)) {
        const full = `${subject}\n${body.slice(0, 3000)}\n${atts.map((a) => a.text.slice(0, 4000)).join("\n")}`;
        const amt = full.match(/(?:grand\s+total|total\s+amount|invoice\s+value|net\s+amount|order\s+value|po\s+value|value|total|amount)[^0-9\n]{0,25}(?:rs\.?|₹|inr)?\s*([\d,]{4,}(?:\.\d+)?)/i);
        const amount = amt ? parseFloat(amt[1].replace(/,/g, "")) : null;
        const day = date.toISOString().slice(0, 10);
        // the document itself: the PDF (or a real scan), never the logo / signature pictures that ride along in the mail
        const file0 = (atts.find((a) => /pdf/i.test(a.mime)) ?? atts.find((a) => !/^image\//i.test(a.mime)) ?? atts[0])?.saved ?? null;
        if (c.kind === "po") {
          const no = c.poRefs[0] ?? null;
          const dup = await db.query("SELECT 1 FROM purchase_orders WHERE enquiry_id=$1 AND COALESCE(po_no,'')=COALESCE($2,'')", [enquiryId, no]);
          if (!dup.rows.length) {
            await db.query("INSERT INTO purchase_orders (enquiry_id, po_no, po_date, value, pdf_url) VALUES ($1,$2,$3::date,$4,$5)", [enquiryId, no, day, amount, file0]);
            await db.query("UPDATE enquiries SET stage='po', status='won' WHERE id=$1 AND stage IN ('enquiry','quoted','revised')", [enquiryId]);
            await db.query("INSERT INTO activity (enquiry_id, action, detail) VALUES ($1,'PO received (from email)',$2)", [enquiryId, no ?? subject.slice(0, 100)]);
          }
        } else if (c.kind === "pi") {
          const no = c.piRefs[0] ?? null;
          const dup = await db.query("SELECT 1 FROM proforma_invoices WHERE enquiry_id=$1 AND COALESCE(pi_no,'')=COALESCE($2,'')", [enquiryId, no]);
          if (!dup.rows.length && (no || amount)) {
            await db.query("INSERT INTO proforma_invoices (enquiry_id, pi_no, pi_date, amount, pdf_url) VALUES ($1,$2,$3::date,$4,$5)", [enquiryId, no, day, amount, file0]);
            await db.query("UPDATE enquiries SET stage='pi' WHERE id=$1 AND stage IN ('enquiry','quoted','revised','po')", [enquiryId]);
          }
        } else {
          const no = c.invoiceRefs[0] ?? null;
          const dup = await db.query("SELECT 1 FROM invoices WHERE enquiry_id=$1 AND COALESCE(invoice_no,'')=COALESCE($2,'')", [enquiryId, no]);
          if (!dup.rows.length) {
            await db.query("INSERT INTO invoices (enquiry_id, invoice_no, invoice_date, amount, pdf_url) VALUES ($1,$2,$3::date,$4,$5)", [enquiryId, no, day, amount, file0]);
            await db.query("UPDATE enquiries SET stage='invoiced' WHERE id=$1 AND stage IN ('enquiry','quoted','revised','po','pi')", [enquiryId]);
          }
        }
      }
      if (enquiryId && c.kind === "regret" && !g.__confirmEnquiries) { // live mail: a person confirms before an enquiry is called lost
        await db.query("UPDATE enquiries SET stage='lost', status='lost', lost_reason=COALESCE(lost_reason,$2) WHERE id=$1 AND stage IN ('enquiry','quoted','revised')",
          [enquiryId, "Regret per email " + date.toISOString().slice(0, 10)]);
        needsReview = true; // auto-marked lost from wording - a person should confirm
      }

      await db.query(
        `INSERT INTO emails (gmail_msg_id, mailbox, thread_id, thread_hex, from_addr, to_addr, cc_addr, subject, sent_at, snippet, body_text, labels,
                             direction, has_attachments, client_id, enquiry_id, classification, confidence, reasons, matched_by, refs, needs_review, source_file, message_id, from_name, names, body_html)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,$22,$23,$24,$25,$26,$27)`,
        [key, mailbox, threadId, threadHex, from, to.join(", "), cc.join(", "), subject.slice(0, 500), date.toISOString(), body.slice(0, 240).replace(/\s+/g, " "),
         body.slice(0, 20000), labels, c.direction, atts.length > 0, clientId, enquiryId, c.kind, c.confidence, c.reasons.join("; "), matchedBy,
         JSON.stringify({ quote: c.quoteRefs, po: c.poRefs, pi: c.piRefs, invoice: c.invoiceRefs }), needsReview || (!clientId && !enquiryId && !["internal", "vendor", "other"].includes(c.kind)),
         path.basename(file), midRaw || null, mail.from?.value[0]?.name ?? null, JSON.stringify(nameMap(mail)),
         typeof mail.html === "string" ? mail.html.slice(0, 300000) : null],
      );
      for (const a of atts) {
        await db.query("INSERT INTO email_attachments (email_key, filename, mime, size, sha1, text_content, saved_path, kind) VALUES ($1,$2,$3,$4,$5,$6,$7,$8)",
          [key, a.filename, a.mime, a.size, a.sha, a.text.slice(0, 80000), a.saved, a.kind]);
        if ((enquiryId || clientId) && (a.kind !== "other" || /\.(pdf|dwg|dxf|docx?|xlsx?)$/i.test(a.filename) || (/\.(jpe?g|png|tiff?)$/i.test(a.filename) && a.size >= 40000 && !/^(image\d+|outlook|~)/i.test(a.filename) && !/(logo|signature|banner|footer|facebook|linkedin|twitter|instagram|youtube)/i.test(a.filename)))) {
          await db.query("INSERT INTO documents (enquiry_id, client_id, kind, name, url, gmail_msg_id) VALUES ($1,$2,$3,$4,$5,$6)",
            [enquiryId, clientId, a.kind, a.filename, "file:///" + a.saved.replace(/\\/g, "/"), key]);
        }
      }
      if (threadId) threadMap.set(threadId, { enquiry: enquiryId ?? threadMap.get(threadId)?.enquiry ?? null, client: clientId ?? threadMap.get(threadId)?.client ?? null });

      st.processed++;
      flush();
      st.byKind[c.kind] = (st.byKind[c.kind] ?? 0) + 1;
      if (enquiryId || clientId) st.matched++;
      if (needsReview) st.review++;
    } catch (e) {
      st.errors++;
      st.lastError = String((e as Error).message ?? e).slice(0, 300);
    }
  }
  if (opts.business) {
    // requests / quotations / POs that belong to no enquiry yet wait for a person (the review list), never auto-created
    await db.query(
      `UPDATE emails SET inbox_status='history' WHERE mailbox=$1 AND source_file=$2 AND enquiry_id IS NULL AND inbox_status IS NULL AND classification = ANY($3::text[])`,
      [mailbox, path.basename(file), REVIEW_KINDS]);
  }
  st.bytesDone = st.bytesTotal;
  st.current = null;
  st.running = false;
  st.finishedAt = Date.now();
  flush(true);
}
