// Mails that belong to no enquiry are grouped into conversations; a small AI model says whether each is a customer, a vendor or junk;
// real customers get a company (lead), an enquiry, its rolls, and every mail of the conversation linked to it. Runs inside the app.
import { query, run } from "./db";
import { emailOf as _e, junkSender, junkSubject } from "./ingest/business";

void _e;
const MODEL = process.env.TRIAGE_MODEL ?? "claude-haiku-5-5";
const OWN = /@(ashokarolls\.com|ashokaroll\w*\.\w+|ashokarollsbharat\.com|amdllp|credflow)/i;
const FREE = /@(gmail|yahoo|yahoo\.co\.in|rediffmail|hotmail|outlook|live|icloud|aol|protonmail|ymail|zohomail)\./i;
const BIZ = "('enquiry','quotation','revised_quotation','po','pi','invoice','invoice_issued','payment','revision_request','regret')";

interface M { id: string; mailbox: string; dir: string; cls: string; from: string | null; to: string | null; subj: string | null; at: string; att: boolean; body: string | null }
interface Conv { key: string; party: string; subject: string; mails: M[] }
type Verdict = { kind?: string; company?: string | null; confidence?: number; summary?: string | null; contact_name?: string | null; city?: string | null; country?: string | null; work?: string | null; contact_phone?: string | null; rolls?: { roll_type?: string | null; qty?: number | null; dia?: number | null; fl?: number | null }[] };

const addrs = (s: string | null) => (s ?? "").toLowerCase().match(/[a-z0-9._%+\-']+@[a-z0-9.\-]+\.[a-z]{2,}/g) ?? [];
const normSubj = (s: string | null) => (s ?? "").toLowerCase().replace(/^((re|fwd?|fw|aw|sv)\s*:\s*)+/g, "").replace(/\s+/g, " ").replace(/[\d]{4,}/g, "#").trim().slice(0, 80);

async function collect(): Promise<Conv[]> {
  const rows = await query<M>(
    `SELECT m.gmail_msg_id AS id, m.mailbox, m.direction AS dir, m.classification AS cls, m.from_addr AS "from", m.to_addr AS "to", m.subject AS subj, m.sent_at::text AS at, m.has_attachments AS att, left(m.body_text, 600) AS body
     FROM emails m WHERE m.enquiry_id IS NULL AND m.direction IN ('in','out') AND m.classification IN ${BIZ} ORDER BY m.sent_at`);
  const convs = new Map<string, Conv>();
  for (const m of rows) {
    if (junkSubject(m.subj ?? "")) continue;
    const party = (m.dir === "in" ? addrs(m.from) : addrs(m.to)).filter((a) => !OWN.test(a))[0];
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

export let lastAiError = "";
export async function askJson(prompt: string, maxTokens = 500): Promise<Record<string, unknown> | null> {
  const key = process.env.ANTHROPIC_API_KEY?.trim();
  if (!key) return null;
  for (let a = 0; a < 5; a++) {
    const r = await fetch("https://api.anthropic.com/v1/messages", {
      method: "POST", headers: { "x-api-key": key, "anthropic-version": "2023-06-01", "content-type": "application/json" },
      body: JSON.stringify({ model: MODEL, thinking: { type: /haiku/i.test(String(MODEL)) ? "disabled" : "between_tools" }, max_tokens: maxTokens, messages: [{ role: "user", content: prompt }] }), signal: AbortSignal.timeout(60_000),
    }).catch(() => null);
    if (!r) { await new Promise((x) => setTimeout(x, 3000)); continue; }
    if (r.status === 429 || r.status >= 500) { await new Promise((x) => setTimeout(x, 5000 * (a + 1))); continue; }
    if (!r.ok) { lastAiError = `HTTP ${r.status}: ${(await r.text().catch(() => "")).slice(0, 160)}`; return null; }
    const j = (await r.json()) as { content?: { text?: string }[] };
    const t = (j.content ?? []).map((x) => x.text ?? "").join("");
    try { return JSON.parse(t.slice(t.indexOf("{"), t.lastIndexOf("}") + 1)); } catch { lastAiError = `not JSON: ${t.slice(0, 120)}`; return null; }
  }
  return null;
}

/** Sorts every conversation that has not been sorted yet. Results are kept, so it can be run again. */
export async function classifyConversations(log: (s: string) => void): Promise<void> {
  await run("CREATE TABLE IF NOT EXISTS mail_triage (conv_key text PRIMARY KEY, result jsonb NOT NULL, n_mails int, made_at timestamptz DEFAULT now())");
  const convs = await collect();
  const done = new Set((await query<{ conv_key: string }>("SELECT conv_key FROM mail_triage")).map((r) => r.conv_key));
  const todo = convs.filter((c) => !done.has(c.key));
  log(`conversations ${convs.length}; to sort ${todo.length}`);
  let i = 0, n = 0, failed = 0;
  const work = async () => { for (;;) { const c = todo[i++]; if (!c) return; const r = await askJson(PROMPT(c)); if (r) await run("INSERT INTO mail_triage (conv_key, result, n_mails) VALUES ($1,$2,$3) ON CONFLICT (conv_key) DO UPDATE SET result=$2", [c.key, JSON.stringify(r), c.mails.length]); else failed++; n++; if (n % 100 === 0) log(`  sorted ${n}/${todo.length}`); } };
  await Promise.all([work(), work(), work()]);
  log(`sorted ${n - failed}, failed ${failed}${failed ? ` (last problem: ${lastAiError})` : ""}`);
}

/** Makes companies, enquiries and links for the customer conversations that show real engagement; marks vendor and junk mail. */
export async function applyTriage(log: (s: string) => void): Promise<void> {
  const convs = await collect();
  const res = new Map((await query<{ conv_key: string; result: Verdict }>("SELECT conv_key, result FROM mail_triage")).map((r) => [r.conv_key, r.result]));
  const mgr = await query<{ id: number; name: string }>("SELECT id, name FROM app_users");
  const manoj = mgr.find((u) => u.name === "Manoj Gupta")?.id ?? null;
  const clients = await query<{ id: number; name: string }>("SELECT id, name FROM clients WHERE NOT hidden");
  const norm = (s: string) => s.toLowerCase().replace(/\b(pvt|private|ltd|limited|llp|inc|co|company|corp|the)\b/g, "").replace(/[^a-z0-9]/g, "");
  const byName = new Map(clients.map((c) => [norm(c.name), c.id]));
  const contactDom = new Map<string, number>();
  for (const r of await query<{ email: string; client_id: number }>("SELECT lower(email) email, client_id FROM contacts WHERE email LIKE '%@%'")) { const d = r.email.split("@")[1]; if (!FREE.test("@" + d + ".") && !OWN.test(r.email) && !contactDom.has(d)) contactDom.set(d, r.client_id); }
  let madeClients = 0, madeEnq = 0, linked = 0, vendor = 0, junk = 0;
  for (const c of convs) {
    const r = res.get(c.key); if (!r) continue;
    const conf = r.confidence ?? 0;
    if ((r.kind === "vendor" || r.kind === "junk") && conf >= 0.7) { await run("UPDATE emails SET classification=$2 WHERE gmail_msg_id = ANY($1::text[]) AND enquiry_id IS NULL", [c.mails.map((m) => m.id), r.kind === "vendor" ? "vendor" : "other"]); r.kind === "vendor" ? vendor++ : junk++; continue; }
    if (r.kind !== "customer" || conf < 0.7) continue;
    const answered = c.mails.some((m) => m.dir === "out");
    const corporate = !FREE.test("@" + c.party + ".") && !c.party.includes("@");
    if (!answered && !(corporate && (r.rolls ?? []).some((x) => x.roll_type))) continue;
    const company = (r.company ?? "").trim();
    let clientId = contactDom.get(c.party) ?? (company ? byName.get(norm(company)) : undefined);
    let isNew = false;
    if (!clientId) {
      if (company.length < 3) continue;
      const ins = await query<{ id: number }>("INSERT INTO clients (name, customer_type, market_type, name_ok, city) VALUES ($1,'New Prospect',$2,true,$3) RETURNING id", [company.slice(0, 120), r.country && !/india/i.test(r.country) ? "Export" : "Domestic", r.city ?? null]);
      clientId = ins[0].id; isNew = true; madeClients++; byName.set(norm(company), clientId); if (!FREE.test("@" + c.party + ".")) contactDom.set(c.party, clientId);
    }
    const first = c.mails[0]; const d = first.at.slice(0, 10); const y = +d.slice(0, 4), mo = +d.slice(5, 7);
    const fy = `${mo >= 4 ? y : y - 1}-${String((mo >= 4 ? y + 1 : y) % 100).padStart(2, "0")}`;
    const mx = await query<{ n: number }>("SELECT COALESCE(max(substring(enquiry_no from '[0-9]+$')::int),0)::int n FROM enquiries WHERE enquiry_no LIKE $1", [`AR/ENQ/${fy}/%`]);
    const no = `AR/ENQ/${fy}/${String((mx[0]?.n ?? 0) + 1).padStart(4, "0")}`;
    const stage = c.mails.some((m) => m.cls === "po") ? "po" : c.mails.some((m) => ["quotation", "revised_quotation"].includes(m.cls) && m.dir === "out") ? "quoted" : "enquiry";
    const e = await query<{ id: number }>(
      `INSERT INTO enquiries (enquiry_no, client_id, enquiry_date, received_at, source, enquiry_type, subject, sales_manager_id, stage, status) VALUES ($1,$2,$3::date,$4::timestamptz,$5,$6,$7,$8,$9,'open') RETURNING id`,
      [no, clientId, d, first.at, `Email - ${first.mailbox}@`, r.work === "jobwork" ? "jobwork" : "new_roll", (r.summary ?? c.subject).slice(0, 200), first.mailbox === "manoj" ? manoj : null, stage]);
    const eid = e[0].id; madeEnq++;
    if (!answered && Date.now() - Date.parse(first.at) > 365 * 86_400_000) await run("UPDATE enquiries SET dormant=true WHERE id=$1", [eid]);
    await run("UPDATE emails SET enquiry_id=$2, client_id=$3, matched_by='triage' WHERE gmail_msg_id = ANY($1::text[]) AND enquiry_id IS NULL", [c.mails.map((m) => m.id), eid, clientId]); linked += c.mails.length;
    let ln = 0; for (const ro of r.rolls ?? []) { if (!ro.roll_type) continue; ln++; await run("INSERT INTO enquiry_rolls (enquiry_id, line_no, roll_type, qty, dia, fl) VALUES ($1,$2,$3,$4,$5,$6)", [eid, ln, ro.roll_type.slice(0, 80), Math.max(1, Math.round(ro.qty ?? 1)), ro.dia ?? null, ro.fl ?? null]); }
    if (r.contact_name && isNew) { const em = addrs(c.mails.find((m) => m.dir === "in")?.from ?? "")[0]; if (em) await run("INSERT INTO contacts (client_id, name, email, phone, is_primary) VALUES ($1,$2,$3,$4,true)", [clientId, r.contact_name.slice(0, 80), em, r.contact_phone ?? null]); }
  }
  log(`new companies ${madeClients}; new enquiries ${madeEnq}; mails linked ${linked}; vendor conversations ${vendor}; junk ${junk}`);
}
