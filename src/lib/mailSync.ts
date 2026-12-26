// Live mail: asks Gmail for anything new in marketing@, stores it through the same pipeline as the one-off import,
// and leaves enquiry-looking mail in the "New enquiries" box for a human click.
import fs from "node:fs";
import path from "node:path";
import { simpleParser } from "mailparser";
import { query, run } from "./db";
import { cached } from "./cache";
import { gmailConfigured, readToken, countCall } from "./gmail";
import { MAIL_DIR, setConfirmEnquiries, startIngest, ingestStatus } from "./ingest/run";
import { judgeWaiting } from "./mailJudge";
import { fillArrival } from "./mailArrival";
import { collectUpdates, maybeSendDigest } from "./updates";
import { reconcileAll } from "./reconcile";

type G = typeof globalThis & { __mailSync?: { running: boolean; startedAt?: number; lastRecheck?: string; lastAt: number | null; lastNew: number; lastError: string | null; timer?: boolean; retryAt?: number } };
const g = globalThis as G;
export const mailState = () => (g.__mailSync ??= { running: false, lastAt: null, lastNew: 0, lastError: null });

const API = "https://gmail.googleapis.com/gmail/v1/users/me";
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
/** Every Gmail call has a time limit, so a dropped connection can never leave a check hanging. */
const gf = (url: string, token: string) => (countCall(), fetch(url, { headers: { Authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(45_000) }));

async function setting(key: string) {
  return (await query<{ value: string }>("SELECT value FROM settings WHERE key=$1", [key]))[0]?.value ?? null;
}

/** One pass: fetch new mail since the last pass (or since the newest mail already stored). Returns how many arrived. */
export async function syncMail(opts: { since?: number; skipLabels?: boolean } = {}): Promise<{ fetched: number; stored: number; waiting: number; gmail?: number; inDb?: number; error?: string }> {
  const st = mailState();
  // a check that has been "running" for over 10 minutes is stuck: let a new one start
  if (st.running && st.startedAt && Date.now() - st.startedAt > 10 * 60_000) st.running = false;
  if (st.running) return { fetched: 0, stored: 0, waiting: await waiting(), error: "A sync is already running" };
  if (!gmailConfigured()) return { fetched: 0, stored: 0, waiting: await waiting(), error: "Gmail is not connected yet" };
  // Google said "too many requests, retry after ...": wait until then, without making any Gmail call (each call made too early pushes the wait further out)
  if (!st.retryAt) st.retryAt = parseInt((await setting("mail_retry_at")) ?? "0", 10) || undefined; // the wait survives a restart of the app
  if (st.retryAt && Date.now() < st.retryAt) return { fetched: 0, stored: 0, waiting: await waiting(), error: `Waiting for Google to allow mail reading again (until ${new Date(st.retryAt).toLocaleTimeString("en-IN", { timeZone: "Asia/Kolkata" })})` };
  st.running = true; st.startedAt = Date.now(); st.lastError = null;
  try {
    const token = await readToken();
    const lastSaved = await setting("mail_sync_v2");
    let since = opts.since ?? (lastSaved ? parseInt(lastSaved, 10) : 0);
    if (!since) {
      // first run: start from the newest mail of the one-off export, so the days after it are all brought in
      const newest = (await query<{ t: string | null }>("SELECT max(sent_at)::text AS t FROM emails WHERE source_file IS NULL OR source_file NOT LIKE 'live-%'"))[0]?.t;
      since = newest ? Math.floor(new Date(newest).getTime() / 1000) - 86_400 : Math.floor(Date.now() / 1000) - 7 * 86_400;
    }
    const startedAt = Math.floor(Date.now() / 1000);

    // list ids
    const ids: string[] = [];
    let pageToken = "";
    do {
      const url = `${API}/messages?q=${encodeURIComponent(`after:${since - 3600}`)}&maxResults=100${pageToken ? `&pageToken=${pageToken}` : ""}`;
      const r = await gf(url, token);
      if (!r.ok) throw new Error(`Gmail list failed: ${r.status} ${(await r.text()).slice(0, 200)}`);
      const j = (await r.json()) as { messages?: { id: string }[]; nextPageToken?: string };
      ids.push(...(j.messages ?? []).map((m) => m.id));
      pageToken = j.nextPageToken ?? "";
    } while (pageToken && ids.length < 5000);

    // fetch each, write one small mbox
    fs.mkdirSync(MAIL_DIR, { recursive: true });
    const file = path.join(MAIL_DIR, `live-${new Date().toISOString().replace(/[:.]/g, "-")}.mbox`);
    const out: Buffer[] = [];
    let fetched = 0;
    await run("CREATE TABLE IF NOT EXISTS gmail_seen (id text PRIMARY KEY, at timestamptz DEFAULT now())");
    const seen = new Set((await query<{ id: string }>("SELECT id FROM gmail_seen WHERE id = ANY($1::text[])", [ids])).map((x) => x.id));
    const fetchedIds: string[] = [];
    for (const id of ids) {
      if (seen.has(id)) continue; // already downloaded and stored on an earlier pass: never download the same mail twice
      const r = await gf(`${API}/messages/${id}?format=raw`, token);
      if (r.status === 429) { const t = await r.text().catch(() => ""); throw new Error(`Gmail list failed: 429 ${t.slice(0, 200)}`); }
      if (!r.ok) continue;
      const j = (await r.json()) as { raw: string; threadId: string; labelIds?: string[]; internalDate?: string };
      const raw = Buffer.from(j.raw, "base64url");
      // the importer reads Gmail's thread id and labels from Takeout-style headers: add them
      const head = Buffer.from(`X-GM-THRID: ${BigInt("0x" + j.threadId).toString()}\r\nX-Gmail-Labels: ${(j.labelIds ?? []).join(",")}\r\n`);
      // mbox separator in the shape the importer reads: "From <who> Wed Oct 14 15:39:37 +0000 2026"
      const dt = new Date(Number(j.internalDate ?? Date.now()));
      const sep = `${dt.toUTCString().slice(0, 3)} ${dt.toUTCString().slice(8, 11)} ${String(dt.getUTCDate()).padStart(2, " ")} ${dt.toISOString().slice(11, 19)} +0000 ${dt.getUTCFullYear()}`;
      out.push(Buffer.from(`\nFrom live@ashoka ${sep}\n`), head, raw, Buffer.from("\n"));
      fetched++; fetchedIds.push(id);
    }
    let stored = 0;
    if (fetched > 0) {
      fs.writeFileSync(file, Buffer.concat(out));
      setConfirmEnquiries(true);
      await startIngest(file, "marketing");
      // wait for it (it runs in the background)
      for (let i = 0; i < 600 && ingestStatus().running; i++) await sleep(500);
      stored = ingestStatus().processed;
      for (const gid of fetchedIds) await run("INSERT INTO gmail_seen (id) VALUES ($1) ON CONFLICT DO NOTHING", [gid]);
      // replies on existing enquiries that need a person: asks for a better price, regrets, POs, proformas, and any other mail from the client (the mail judge then sends thank-yous and automatic mail to the other list)
      await run(
        `UPDATE emails SET inbox_status='reply'
         WHERE source_file=$1 AND direction='in' AND enquiry_id IS NOT NULL AND inbox_status IS NULL
           AND classification IN ('revision_request','regret','po','pi','followup')
           AND enquiry_id NOT IN (SELECT id FROM enquiries WHERE reply_hold IS NOT NULL)`, [path.basename(file)]);
      // a client mail whose subject says Enquiry / RFQ and that belongs to no enquiry yet is a new request, even if it was filed as a follow-up
      await run(
        `UPDATE emails SET classification='enquiry' WHERE source_file=$1 AND direction='in' AND enquiry_id IS NULL AND classification IN ('followup','other')
           AND COALESCE(subject,'') ~* '(enquiry|inquiry|rfq|inq *[#:.-]? *[0-9])' AND COALESCE(subject,'') !~* '^ *(re|fwd?|fw) *:'`, [path.basename(file)]);
      // enquiries wait for a click
      await run(
        `UPDATE emails SET inbox_status='new'
         WHERE source_file=$1 AND classification='enquiry' AND direction='in' AND enquiry_id IS NULL AND inbox_status IS NULL`,
        [path.basename(file)]);
    }
    // remember how far we got right away, so a slow tail never makes the next check start over
    if (!opts.since) await run("INSERT INTO settings (key,value) VALUES ('mail_sync_v2',$1) ON CONFLICT (key) DO UPDATE SET value=EXCLUDED.value", [String(startedAt)]);
    // suppliers we buy from (Polytec for the PU casting machine, Unekar their agent) are not customers: their mail waits in Other mail
    // nothing is thrown away: promos, alerts and bill instructions leave "New enquiries" but wait in "Other mail to check"
    await run(
      `UPDATE emails SET inbox_status='triage'
       WHERE inbox_status='new' AND (
            client_id IN (SELECT id FROM clients WHERE hidden)
         OR COALESCE(from_addr,'') ~* '(noreply|no-reply|alert@|news@|newsletter|edm|mailchimp|brevo|sendgrid|campaign|feedback@|machinio|alibaba|accounts\.google|mailer-daemon|credflow|polytec-industrial\.com|unekar\.com)'
         OR COALESCE(subject,'') ~* '(bill for .* send to|ledger statement|expo\y|exhibition|webinar|summit|conference|visiting us|slots available|special rate|cibil|newsletter|unsubscribe|booth|paperex|propaper|drupa|printpack|security alert)')`);
    // every other client / unknown mail that belongs to no enquiry is also put in front of a person
    await run(
      `UPDATE emails SET inbox_status='triage'
       WHERE direction='in' AND enquiry_id IS NULL AND inbox_status IS NULL AND sent_at > now() - interval '3 days'
         AND classification NOT IN ('internal') AND COALESCE(from_addr,'') !~* '(ashokarolls|ashokaroll1|amdllp)'`);
    // a person-like read of every waiting mail: real requests (even a bare "Quote" with drawings) go to New enquiries, pitches and promos to Other mail
    await judgeWaiting().catch(() => undefined);
    await fillArrival().catch(() => undefined); // which mailbox each waiting mail first landed in
    // waiting mails keep their real layout (tables, bold, lists): fetch the HTML for any that were stored as text only
    const noHtml = await query<{ gmail_msg_id: string; message_id: string }>(
      "SELECT gmail_msg_id, message_id FROM emails WHERE inbox_status='new' AND body_html IS NULL AND message_id IS NOT NULL LIMIT 8");
    const tried = ((globalThis as unknown as { __htmlTried?: Map<string, number> }).__htmlTried ??= new Map<string, number>());
    for (const m of noHtml) {
      if ((tried.get(m.gmail_msg_id) ?? 0) > Date.now() - 6 * 3_600_000) continue; // a mail that could not be fetched is tried again after 6 hours, not every 3 minutes
      tried.set(m.gmail_msg_id, Date.now());
      try {
        const lr = await gf(`${API}/messages?q=${encodeURIComponent("rfc822msgid:" + m.message_id)}&maxResults=1`, token);
        if (lr.status === 429) break; // Google says too many requests: stop here, do not keep asking
        const id = ((await lr.json()) as { messages?: { id: string }[] }).messages?.[0]?.id;
        if (!id) { await run("UPDATE emails SET body_html='' WHERE gmail_msg_id=$1", [m.gmail_msg_id]); continue; }
        const gr = await gf(`${API}/messages/${id}?format=raw`, token);
        const parsed = await simpleParser(Buffer.from(((await gr.json()) as { raw: string }).raw, "base64url"));
        await run("UPDATE emails SET body_html=$2 WHERE gmail_msg_id=$1", [m.gmail_msg_id, typeof parsed.html === "string" ? parsed.html.slice(0, 300000) : ""]);
      } catch { /* try again next pass */ }
    }
    await clearAnsweredReplies();
    await reconcileAll().catch((e) => console.error("reconcileAll", e));
    await collectUpdates().catch((e) => console.error("collectUpdates", e));
    await maybeSendDigest().catch((e) => console.error("digest", e));
    if (!opts.since) await run("INSERT INTO settings (key,value) VALUES ('mail_sync_v2',$1) ON CONFLICT (key) DO UPDATE SET value=EXCLUDED.value", [String(startedAt)]);
    st.lastAt = Date.now(); st.lastNew = stored;
    const inDb = (await query<{ n: number }>("SELECT count(*)::int AS n FROM emails WHERE sent_at >= to_timestamp($1)", [since]))[0]?.n ?? 0;
    return { fetched, stored, waiting: await waiting(), gmail: ids.length, inDb };
  } catch (e) {
    st.lastError = String((e as Error).message ?? e);
    if (/ 429 /.test(st.lastError) || /rateLimitExceeded/.test(st.lastError)) { const m = st.lastError.match(/Retry after (\d{4}-\d{2}-\d{2}T[\d:.]+Z)/); st.retryAt = (m ? new Date(m[1]).getTime() : Date.now()) + 5 * 60_000; void run("INSERT INTO settings (key,value) VALUES ('mail_retry_at',$1) ON CONFLICT (key) DO UPDATE SET value=EXCLUDED.value", [String(st.retryAt)]); }
    return { fetched: 0, stored: 0, waiting: await waiting(), error: st.lastError };
  } finally {
    if (!opts.skipLabels && !(st.retryAt && Date.now() < st.retryAt)) import("./mailLabels").then(async (m) => { await m.processInstructions(); await (await import("./mailRead")).readBatch(40, 60); await (await import("./industryAuto")).fillIndustries(6); await (await import("./sentQuotes")).recordSentQuotations().catch((e) => console.error("[sent quotations]", String(e).slice(0, 200))); await (await import("./sentQuotes")).recordQuotedPIs().catch((e) => console.error("[quoted PIs]", String(e).slice(0, 200))); if ((await setting("mail_labels_auto")) === "1") await m.labelBatch(60); }).catch((e) => console.error("[mail labels] the label pass failed:", String(e?.stack ?? e).slice(0, 600))); // only once the person has switched the automatic labelling on
    st.running = false;
  }
}

/** New enquiries (need Create/Not an enquiry) and replies on existing enquiries (need a look) are different jobs. */
/** A reply is settled once we have written back on that enquiry, and only the latest reply per enquiry needs a look. */
export async function clearAnsweredReplies() {
  const where = `m.inbox_status='reply' AND m.enquiry_id IS NOT NULL AND (
      EXISTS (SELECT 1 FROM emails o WHERE o.enquiry_id=m.enquiry_id AND o.direction='out' AND o.sent_at > m.sent_at)
      OR EXISTS (SELECT 1 FROM emails n WHERE n.enquiry_id=m.enquiry_id AND n.inbox_status='reply' AND n.sent_at > m.sent_at))`;
  const n = (await query<{ n: number }>(`SELECT count(*)::int AS n FROM emails m WHERE ${where}`))[0]?.n ?? 0;
  if (n > 0) await run(`UPDATE emails m SET inbox_status='handled' WHERE ${where}`);
}

export const waitingSplit = (): Promise<{ fresh: number; replies: number; other: number }> => cached("waitingSplit", 30_000, _waitingSplit);
async function _waitingSplit(): Promise<{ fresh: number; replies: number; other: number }> {
  try {
    await clearAnsweredReplies();
    const r = (await query<{ s: string; n: number }>("SELECT inbox_status AS s, count(*)::int AS n FROM emails WHERE inbox_status IN ('new','reply','triage') GROUP BY 1"));
    return { fresh: r.find((x) => x.s === "new")?.n ?? 0, replies: r.find((x) => x.s === "reply")?.n ?? 0, other: r.find((x) => x.s === "triage")?.n ?? 0 };
  } catch { return { fresh: 0, replies: 0, other: 0 }; }
}

export async function waiting(): Promise<number> {
  try { return (await query<{ n: number }>("SELECT count(*)::int AS n FROM emails WHERE inbox_status IN ('new','reply')"))[0]?.n ?? 0; } catch { return 0; }
}

/** Starts the every-3-minutes check once per server process. */
export function startMailTimer() {
  const st = mailState();
  if (st.timer || !gmailConfigured()) return;
  st.timer = true;
  // no check at start-up: every restart of the app used to call Gmail at once, which kept Google's wait going. Mail is read by the 30-minute check or by the Pick enquiry from Gmail button.
  // the database is one process: while someone is clicking through the tracker the background check waits (up to 4 tries, then runs anyway)
  let waited = 0;
  setInterval(() => {
    const last = (globalThis as unknown as { __lastHit?: number }).__lastHit ?? 0;
    if (Date.now() - last < 45_000 && waited < 4) { waited++; return; }
    waited = 0; void syncMail();
  }, 30 * 60_000); // full check: only a safety net
  // a safety net: every 6 hours re-read the last 3 days from Gmail, so a mail that slipped past a normal check is still picked up
  setInterval(() => void syncMail({ since: Math.floor(Date.now() / 1000) - 3 * 86_400 }), 6 * 3_600_000);
}
