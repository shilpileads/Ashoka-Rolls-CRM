// Sorts the business-looking mails that belong to no enquiry into CONVERSATIONS (same other party + same subject), asks a small AI model whether each is
// a customer, a vendor or junk, and for real customers makes the company (as a lead), the enquiry, its rolls and links every mail of the conversation to it.
// Quotation / PO / PI records are then made from those mails by scripts/map-gaps.ts. App STOPPED.
//   npx tsx --env-file=.env.local scripts/triage-unlinked.ts plan      -> counts only
//   npx tsx --env-file=.env.local scripts/triage-unlinked.ts classify  -> asks the AI (results are kept, so it can be repeated for free)
//   npx tsx --env-file=.env.local scripts/triage-unlinked.ts report    -> what the AI said, in numbers and examples
//   npx tsx --env-file=.env.local scripts/triage-unlinked.ts apply     -> creates companies / enquiries and links the mails (a backup of the ids is saved)
import fs from "node:fs";
import path from "node:path";
import { query, run } from "../src/lib/db";
import { emailOf, junkSender, junkSubject } from "../src/lib/ingest/business";

const MODE = process.argv[2] ?? "plan";
const MODEL = process.env.TRIAGE_MODEL ?? "claude-haiku-5-5";
const KEY = process.env.ANTHROPIC_API_KEY?.trim();
const OWN = /@(ashokarolls\.com|ashokaroll\w*\.\w+|ashokarollsbharat\.com|amdllp|credflow)/i;
const FREE = /@(gmail|yahoo|yahoo\.co\.in|rediffmail|hotmail|outlook|live|icloud|aol|protonmail|ymail|zohomail)\./i;
const BIZ = "('enquiry','quotation','revised_quotation','po','pi','invoice','invoice_issued','payment','revision_request','regret')";

interface M { id: string; mailbox: string; dir: string; cls: string; from: string | null; to: string | null; subj: string | null; at: string; att: boolean; body: string | null }
interface Conv { key: string; party: string; subject: string; mails: M[] }

const addrs = (s: string | null) => (s ?? "").toLowerCase().match(/[a-z0-9._%+\-']+@[a-z0-9.\-]+\.[a-z]{2,}/g) ?? [];
const normSubj = (s: string | null) => (s ?? "").toLowerCase().replace(/^((re|fwd?|fw|aw|sv)\s*:\s*)+/g, "").replace(/\s+/g, " ").replace(/[\d]{4,}/g, "#").trim().slice(0, 80);

async function collect(): Promise<Conv[]> {
  const rows = await query<M>(
    `SELECT m.gmail_msg_id AS id, m.mailbox, m.direction AS dir, m.classification AS cls, m.from_addr AS "from", m.to_addr AS "to", m.subject AS subj, m.sent_at::text AS at, m.has_attachments AS att, left(m.body_text, 600) AS body
     FROM emails m WHERE m.enquiry_id IS NULL AND m.direction IN ('in','out') AND m.classification IN ${BIZ} ORDER BY m.sent_at`);
  const convs = new Map<string, Conv>();
  for (const m of rows) {
    if (junkSubject(m.subj ?? "")) continue;
    const others = (m.dir === "in" ? addrs(m.from) : [...addrs(m.to)]).filter((a) => !OWN.test(a));
    const party = others[0];
    if (!party || junkSender(party)) continue;
    const dom = FREE.test(party) ? party : party.split("@")[1];
    const key = `${dom}|${normSubj(m.subj)}`;
    const c = convs.get(key) ?? { key, party: dom, subject: normSubj(m.subj), mails: [] };
    c.mails.push(m); convs.set(key, c);
  }
  return [...convs.values()];
}

const PROMPT = (c: Conv) => `Ashoka Rolls LLP (Ghaziabad / Ahmedabad, India) MAKES, recoats, grinds and repairs industrial rolls (rubber, polyurethane, ceramic, chrome) for paper, packaging, steel, textile and printing mills, and machine spares.
Below is ONE email conversation between Ashoka Rolls and an outside party. Decide what it is.
Reply with ONE JSON object only:
{"kind":"customer"|"vendor"|"junk"|"other","company":string|null,"city":string|null,"country":string|null,"contact_name":string|null,"contact_phone":string|null,
 "work":"new_roll"|"jobwork"|null,"summary":string|null,"rolls":[{"roll_type":string|null,"qty":number|null,"dia":number|null,"fl":number|null}],"confidence":number}
- "customer": the other party wants Ashoka to SUPPLY or SERVICE rolls / roll parts, or Ashoka sent them a quotation / proforma / invoice for them, or they sent a purchase order or payment to Ashoka.
- "vendor": Ashoka is BUYING from them (chemicals, steel, bearings, software, services, machines) or they are selling to Ashoka.
- "junk": advertising, marketplace, newsletter, banking, travel, exhibition, hiring, unsolicited pitches, spam, scams.
- "other": internal or personal or unclear.
"company" is the other party's company name as written in the mails (signature or domain), "summary" a short title of the request ("Enquiry for suction rolls"). Sizes in mm. Use null when not stated; never guess. "confidence" 0 to 1.

PARTY: ${c.party}
MAILS (oldest first):
${c.mails.slice(0, 8).map((m) => `- ${m.at.slice(0, 10)} ${m.dir === "in" ? "FROM them" : "TO them"} [${m.mailbox}] "${m.subj ?? ""}"${m.att ? " (has attachment)" : ""}\n  ${(m.body ?? "").replace(/\s+/g, " ").slice(0, 380)}`).join("\n")}`;

async function ask(c: Conv): Promise<Record<string, unknown> | null> {
  for (let a = 0; a < 4; a++) {
    const r = await fetch("https://api.anthropic.com/v1/messages", {
      method: "POST", headers: { "x-api-key": KEY!, "anthropic-version": "2023-06-01", "content-type": "application/json" },
      body: JSON.stringify({ model: MODEL, max_tokens: 500, messages: [{ role: "user", content: PROMPT(c) }] }), signal: AbortSignal.timeout(60_000),
    }).catch(() => null);
    if (!r) { await new Promise((x) => setTimeout(x, 3000)); continue; }
    if (r.status === 429 || r.status >= 500) { await new Promise((x) => setTimeout(x, 4000 * (a + 1))); continue; }
    if (!r.ok) return null;
    const j = (await r.json()) as { content?: { text?: string }[] };
    const t = (j.content ?? []).map((x) => x.text ?? "").join("");
    try { return JSON.parse(t.slice(t.indexOf("{"), t.lastIndexOf("}") + 1)); } catch { return null; }
  }
  return null;
}

(async () => {
  await run("CREATE TABLE IF NOT EXISTS mail_triage (conv_key text PRIMARY KEY, result jsonb NOT NULL, n_mails int, made_at timestamptz DEFAULT now())");
  const convs = await collect();
  const done = new Map((await query<{ conv_key: string; result: Record<string, unknown> }>("SELECT conv_key, result FROM mail_triage")).map((r) => [r.conv_key, r.result]));
  console.log(`conversations: ${convs.length} (${convs.reduce((t, c) => t + c.mails.length, 0)} mails); already sorted: ${convs.filter((c) => done.has(c.key)).length}`);
  if (MODE === "plan") process.exit(0);

  if (MODE === "classify") {
    if (!KEY) { console.error("No ANTHROPIC_API_KEY"); process.exit(1); }
    const todo = convs.filter((c) => !done.has(c.key));
    let i = 0, n = 0;
    const work = async () => { for (;;) { const c = todo[i++]; if (!c) return; const r = await ask(c); if (r) { await run("INSERT INTO mail_triage (conv_key, result, n_mails) VALUES ($1,$2,$3) ON CONFLICT (conv_key) DO UPDATE SET result=$2", [c.key, JSON.stringify(r), c.mails.length]); } n++; if (n % 50 === 0) console.log(`  ${n}/${todo.length}`); } };
    await Promise.all([work(), work(), work(), work()]);
    console.log(`classified ${n}`);
    process.exit(0);
  }

  const R = (c: Conv) => done.get(c.key) as { kind?: string; company?: string | null; confidence?: number; summary?: string | null; contact_name?: string | null; city?: string | null; country?: string | null; work?: string | null; contact_phone?: string | null; rolls?: { roll_type?: string | null; qty?: number | null; dia?: number | null; fl?: number | null }[] } | undefined;
  if (MODE === "report") {
    const by: Record<string, number> = {}; let mails: Record<string, number> = {};
    for (const c of convs) { const r = R(c); const k = r ? `${r.kind}${(r.confidence ?? 0) >= 0.7 ? "" : " (low)"}` : "not sorted"; by[k] = (by[k] ?? 0) + 1; mails[k] = (mails[k] ?? 0) + c.mails.length; }
    console.log("conversations:", JSON.stringify(by)); console.log("mails:", JSON.stringify(mails));
    const cust = convs.filter((c) => R(c)?.kind === "customer" && (R(c)?.confidence ?? 0) >= 0.7);
    console.log("customers by company:", cust.length, "conversations;", new Set(cust.map((c) => (R(c)?.company ?? c.party).toLowerCase())).size, "companies");
    console.log("examples:", cust.slice(0, 14).map((c) => `${R(c)?.company} | ${R(c)?.summary} | ${c.mails.length} mails`).join("\n  "));
    process.exit(0);
  }

  // ---------- apply
  if (MODE === "apply") {
    const mailboxManager: Record<string, number | null> = {};
    const mgr = await query<{ id: number; name: string }>("SELECT id, name FROM app_users");
    mailboxManager.manoj = mgr.find((u) => u.name === "Manoj Gupta")?.id ?? null;
    const undo: { enquiry_id: number; client_id: number; new_client: boolean; mails: string[] }[] = [];
    const clients = await query<{ id: number; name: string }>("SELECT id, name FROM clients WHERE NOT hidden");
    const norm = (s: string) => s.toLowerCase().replace(/\b(pvt|private|ltd|limited|llp|inc|co|company|corp|the)\b/g, "").replace(/[^a-z0-9]/g, "");
    const byName = new Map(clients.map((c) => [norm(c.name), c.id]));
    const contactDom = new Map<string, number>();
    for (const r of await query<{ email: string; client_id: number }>("SELECT lower(email) email, client_id FROM contacts WHERE email LIKE '%@%'")) { const d = r.email.split("@")[1]; if (!FREE.test("@" + d + ".") && !OWN.test(r.email) && !contactDom.has(d)) contactDom.set(d, r.client_id); }
    let madeClients = 0, madeEnq = 0, linked = 0, vendor = 0, junk = 0;
    // group the customer conversations by company so one company's several conversations land on one client
    for (const c of convs) {
      const r = R(c); if (!r) continue;
      if (r.kind === "vendor" || r.kind === "junk") { if ((r.confidence ?? 0) >= 0.7) { await run("UPDATE emails SET classification=$2 WHERE gmail_msg_id = ANY($1::text[]) AND enquiry_id IS NULL", [c.mails.map((m) => m.id), r.kind === "vendor" ? "vendor" : "other"]); r.kind === "vendor" ? vendor++ : junk++; } continue; }
      if (r.kind !== "customer" || (r.confidence ?? 0) < 0.7) continue;
      // real engagement only: Ashoka answered / sent something, or a company (not a free mailbox) described the rolls it wants
      const answered = c.mails.some((m) => m.dir === "out");
      const corporate = !FREE.test("@" + c.party + ".") && !c.party.includes("@");
      if (!answered && !(corporate && (r.rolls ?? []).some((x) => x.roll_type))) continue;
      const company = (r.company ?? "").trim();
      let clientId = contactDom.get(c.party) ?? (company ? byName.get(norm(company)) : undefined);
      let isNew = false;
      if (!clientId) {
        if (!company || company.length < 3) continue;
        const ins = await query<{ id: number }>("INSERT INTO clients (name, customer_type, market_type, name_ok, city) VALUES ($1,'New Prospect',$2,true,$3) RETURNING id", [company.slice(0, 120), r.country && !/india/i.test(r.country) ? "Export" : "Domestic", r.city ?? null]);
        clientId = ins[0].id; isNew = true; madeClients++; byName.set(norm(company), clientId); if (!FREE.test("@" + c.party + ".")) contactDom.set(c.party, clientId);
      }
      const first = c.mails[0];
      const d = first.at.slice(0, 10); const y = +d.slice(0, 4), mo = +d.slice(5, 7); const fy = `${mo >= 4 ? y : y - 1}-${String((mo >= 4 ? y + 1 : y) % 100).padStart(2, "0")}`;
      const mx = await query<{ n: number }>("SELECT COALESCE(max(substring(enquiry_no from '[0-9]+$')::int),0)::int n FROM enquiries WHERE enquiry_no LIKE $1", [`AR/ENQ/${fy}/%`]);
      const no = `AR/ENQ/${fy}/${String((mx[0]?.n ?? 0) + 1).padStart(4, "0")}`;
      const stage = c.mails.some((m) => m.cls === "po") ? "po" : c.mails.some((m) => ["quotation", "revised_quotation"].includes(m.cls) && m.dir === "out") ? "quoted" : "enquiry";
      const e = await query<{ id: number }>(
        `INSERT INTO enquiries (enquiry_no, client_id, enquiry_date, received_at, source, enquiry_type, jobwork_types, subject, sales_manager_id, stage, status)
         VALUES ($1,$2,$3::date,$4::timestamptz,$5,$6,NULL,$7,$8,$9,'open') RETURNING id`,
        [no, clientId, d, first.at, `Email - ${first.mailbox}@`, r.work === "jobwork" ? "jobwork" : "new_roll", (r.summary ?? c.subject).slice(0, 200), mailboxManager[first.mailbox] ?? null, stage]);
      const eid = e[0].id; madeEnq++;
      if (!answered && Date.now() - Date.parse(first.at) > 365 * 86_400_000) await run("UPDATE enquiries SET dormant=true WHERE id=$1", [eid]);
      await run("UPDATE emails SET enquiry_id=$2, client_id=$3, matched_by='triage' WHERE gmail_msg_id = ANY($1::text[]) AND enquiry_id IS NULL", [c.mails.map((m) => m.id), eid, clientId]); linked += c.mails.length;
      let ln = 0; for (const ro of r.rolls ?? []) { if (!ro.roll_type) continue; ln++; await run("INSERT INTO enquiry_rolls (enquiry_id, line_no, roll_type, qty, dia, fl) VALUES ($1,$2,$3,$4,$5,$6)", [eid, ln, ro.roll_type.slice(0, 80), Math.max(1, Math.round(ro.qty ?? 1)), ro.dia ?? null, ro.fl ?? null]); }
      if (r.contact_name && isNew) { const em = addrs(c.mails.find((m) => m.dir === "in")?.from ?? "")[0]; if (em) await run("INSERT INTO contacts (client_id, name, email, phone, is_primary) VALUES ($1,$2,$3,$4,true)", [clientId, r.contact_name.slice(0, 80), em, r.contact_phone ?? null]); }
      undo.push({ enquiry_id: eid, client_id: clientId, new_client: isNew, mails: c.mails.map((m) => m.id) });
    }
    fs.writeFileSync(path.resolve(process.cwd(), "..", "data", "triage-undo-2026-10-23.json"), JSON.stringify(undo));
    console.log(`new companies ${madeClients}; new enquiries ${madeEnq}; mails linked ${linked}; vendor conversations marked ${vendor}; junk marked ${junk}`);
    process.exit(0);
  }
})();
