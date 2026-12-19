// Reads each lead's mails with Claude and writes a verdict on the company: customer / maybe / not. Nothing is hidden by this script.
import { getDb } from "../src/lib/db";
const KEY = process.env.ANTHROPIC_API_KEY?.trim();
const MODEL = process.env.ANTHROPIC_MODEL ?? "claude-sonnet-5-5";
const PROMPT = `Ashoka Rolls LLP makes, recoats, grinds and repairs industrial rolls (rubber, polyurethane, ceramic, chrome and other coatings) for paper mills, printing, packaging, steel and similar plants. Below are companies with the mails exchanged with them. Decide for EACH company:
- "customer": the mails show them asking Ashoka for a price, quotation, rolls, recoating, grinding or repair, sending a drawing or PO, or Ashoka quoting them. A real buyer or prospect for roll work.
- "not": only promotions, newsletters, advertising offers, vendor or supplier pitches, tender portals, bank/tax/courier notices, job applications, or unrelated mails. Ashoka buying from them also counts as "not" (a supplier).
- "maybe": unclear or too little to tell.
Reply with ONE JSON array only, with no commentary before or after: [{"id":<id>,"verdict":"customer"|"maybe"|"not","why":"<=10 words"}].`;
(async () => {
  if (!KEY) throw new Error("no API key");
  const db = await getDb();
  await db.query("ALTER TABLE clients ADD COLUMN IF NOT EXISTS ai_verdict text");
  await db.query("ALTER TABLE clients ADD COLUMN IF NOT EXISTS ai_reason text");
  const cos = (await db.query<{ id: number; name: string }>(
    `SELECT c.id, c.name FROM clients c WHERE NOT c.hidden AND NOT c.in_tally AND NOT c.not_a_company AND c.ai_verdict IS NULL ORDER BY c.id`)).rows;
  console.log(cos.length, "leads to read");
  let tin = 0, tout = 0;
  for (let i = 0; i < cos.length; i += 6) {
    const items = [];
    for (const c of cos.slice(i, i + 6)) {
      const mails = (await db.query<{ mailbox: string; direction: string; from_addr: string; subject: string; body: string }>(
        `SELECT mailbox, direction, from_addr, subject, left(regexp_replace(COALESCE(body_text, snippet, ''), '\s+', ' ', 'g'), 260) AS body
         FROM emails WHERE client_id=$1 ORDER BY sent_at DESC LIMIT 8`, [c.id])).rows;
      const enq = (await db.query<{ n: number; q: number; po: number }>(
        `SELECT (SELECT count(*)::int FROM enquiries e WHERE e.client_id=$1 AND e.duplicate_of IS NULL) n,
                (SELECT count(*)::int FROM quotes q JOIN enquiries e ON e.id=q.enquiry_id WHERE e.client_id=$1) q,
                (SELECT count(*)::int FROM purchase_orders p JOIN enquiries e ON e.id=p.enquiry_id WHERE e.client_id=$1) po`, [c.id])).rows[0];
      items.push({ id: c.id, company: c.name, enquiries: enq.n, quotations_sent: enq.q, purchase_orders: enq.po, mails: mails.map((m) => ({ box: m.mailbox, dir: m.direction, from: m.from_addr, subject: m.subject, text: m.body })) });
    }
    let res: { id: number; verdict: string; why?: string }[] = [];
    for (let a = 0; a < 3; a++) {
      try {
        const r = await fetch("https://api.anthropic.com/v1/messages", { method: "POST", headers: { "x-api-key": KEY, "anthropic-version": "2023-06-01", "content-type": "application/json" },
          body: JSON.stringify({ model: MODEL, max_tokens: 2500, messages: [{ role: "user", content: `${PROMPT}\n\nCOMPANIES:\n${JSON.stringify(items)}` }] }), signal: AbortSignal.timeout(120_000) });
        if (!r.ok) throw new Error(`${r.status} ${(await r.text()).slice(0, 120)}`);
        const j = (await r.json()) as { content?: { text?: string }[]; usage?: { input_tokens?: number; output_tokens?: number } };
        tin += j.usage?.input_tokens ?? 0; tout += j.usage?.output_tokens ?? 0;
        const t = (j.content ?? []).map((x) => x.text ?? "").join("");
        const got = new Map<number, { id: number; verdict: string; why?: string }>();
        for (const m of t.match(/\[\s*\{[\s\S]*?\}\s*\]/g) ?? []) { try { for (const x of JSON.parse(m)) got.set(x.id, x); } catch { /* skip a malformed block */ } }
        res = [...got.values()]; if (!res.length) throw new Error("no JSON in reply"); break;
      } catch (e) { if (a === 2) throw e; await new Promise((s) => setTimeout(s, 3000)); }
    }
    for (const x of res) if (["customer", "maybe", "not"].includes(x.verdict)) await db.query("UPDATE clients SET ai_verdict=$2, ai_reason=$3 WHERE id=$1", [x.id, x.verdict, (x.why ?? "").slice(0, 120)]);
    console.log(`${Math.min(i + 6, cos.length)}/${cos.length} tokens in ${tin} out ${tout}`);
  }
  const s = (await db.query("SELECT ai_verdict v, count(*)::int n FROM clients WHERE ai_verdict IS NOT NULL GROUP BY 1")).rows;
  console.log("done", JSON.stringify(s));
  process.exit(0);
})();
