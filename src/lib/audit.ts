// Clean-up of what should never have become an enquiry: purchases WE make (suppliers, our group companies), banks, personal mail.
// Nothing is erased: wrong enquiries go to the bin (Restore brings them back) and their mails leave the inbox.
import { query, run } from "./db";
import { askJson } from "./triage";

const FREE = /^(gmail|yahoo|ymail|hotmail|outlook|rediffmail|live|icloud|aol|protonmail)\./i;
const OWN = /(ashokarolls|ashokaroll1|amdllp)/i;

const PROMPT = (e: { subjects: string[]; parties: string[]; snippets: string[]; company: string }) =>
  `Ashoka Rolls LLP is an Indian manufacturer that makes and re-coats industrial rollers (rubber, polyurethane, hard-chrome) for paper, textile, packaging and printing plants. Below is an email conversation that the software filed as a CUSTOMER ENQUIRY from "${e.company}".
Decide who is buying from whom. Reply with ONE JSON object only: {"role":"customer"|"we_buy"|"other","conf":0..1,"why":"short"}.
- "customer": the other party wants rollers, roller recoating, grinding, repair or similar services/goods FROM Ashoka Rolls (a request, a quotation we gave, their purchase order to us, our invoice to them, their payment to us).
- "we_buy": Ashoka Rolls (or its sister company Ashoka Pulp & Paper) is the BUYER: quotations, proformas or purchase orders for machines, chemicals, tools, services, loans, incentives, audits or consultants that the other party sells to Ashoka.
- "other": newsletters, banks, government, travel, personal mail, anything not about selling rollers/roller services.
Subjects: ${e.subjects.join(" | ")}
Other parties: ${e.parties.join(", ")}
Extracts: ${e.snippets.join(" ## ")}`;

export async function auditEnquiries(log: (s: string) => void): Promise<void> {
  await run("CREATE TABLE IF NOT EXISTS mail_block (pattern text PRIMARY KEY, reason text, added_at timestamptz DEFAULT now())");
  await run("CREATE TABLE IF NOT EXISTS enquiry_audit (enquiry_id int PRIMARY KEY, result jsonb NOT NULL, made_at timestamptz DEFAULT now())");

  // 1. our own group: Ashoka Pulp & Paper's mailboxes and purchases are never customer business
  const grp = await query<{ id: number }>("SELECT e.id FROM enquiries e JOIN clients c ON c.id=e.client_id WHERE c.name ILIKE 'ashoka pulp%' AND e.source ILIKE 'Email%' AND e.binned_at IS NULL");
  for (const g of grp) await run("UPDATE enquiries SET duplicate_of=id, binned_at=now() WHERE id=$1", [g.id]);
  const un = await query<{ n: number }>("WITH u AS (UPDATE emails SET enquiry_id=NULL, client_id=NULL, inbox_status='dismissed' WHERE enquiry_id IN (SELECT e.id FROM enquiries e JOIN clients c ON c.id=e.client_id WHERE c.name ILIKE 'ashoka pulp%' AND e.source NOT ILIKE 'Email%') RETURNING 1) SELECT count(*)::int n FROM u");
  await run("UPDATE emails SET inbox_status='dismissed' WHERE inbox_status IN ('new','reply') AND (from_addr ~* 'ashokapulp' OR to_addr ~* 'ashokapulp')");
  log(`our own group company: ${grp.length} purchase threads moved to the bin, ${un[0]?.n ?? 0} mails taken off the Tally record`);

  // 2. sort every e-mail enquiry that has no real sale behind it
  const todo = await query<{ id: number; company: string }>(
    `SELECT e.id, c.name AS company FROM enquiries e JOIN clients c ON c.id=e.client_id
     WHERE e.binned_at IS NULL AND e.source ILIKE 'Email%'
       AND NOT EXISTS (SELECT 1 FROM enquiry_audit a WHERE a.enquiry_id=e.id)
       AND NOT EXISTS (SELECT 1 FROM invoices i WHERE i.enquiry_id=e.id)
     ORDER BY e.id`);
  log(`enquiries to check: ${todo.length}`);
  let i = 0, n = 0, failed = 0;
  const work = async () => {
    for (;;) {
      const t = todo[i++]; if (!t) return;
      const ms = await query<{ subject: string; from_addr: string; to_addr: string; direction: string; snippet: string }>(
        "SELECT subject, from_addr, to_addr, direction, left(coalesce(body_text, snippet, ''), 500) AS snippet FROM emails WHERE enquiry_id=$1 ORDER BY sent_at LIMIT 6", [t.id]);
      if (!ms.length) { n++; continue; }
      const parties = [...new Set(ms.flatMap((m) => (m.direction === "out" ? m.to_addr : m.from_addr)?.split(/[;,]/) ?? []).map((a) => (/[\w.+'-]+@[\w.-]+/.exec(a)?.[0] ?? "").toLowerCase()).filter((a) => a && !OWN.test(a)))].slice(0, 5);
      const r = await askJson(PROMPT({ company: t.company, subjects: [...new Set(ms.map((m) => m.subject))].slice(0, 5), parties, snippets: ms.slice(0, 3).map((m) => m.snippet.replace(/\s+/g, " ")) }), 250);
      if (r && typeof r.role === "string") await run("INSERT INTO enquiry_audit (enquiry_id, result) VALUES ($1,$2) ON CONFLICT (enquiry_id) DO UPDATE SET result=$2", [t.id, JSON.stringify({ ...r, parties })]);
      else failed++;
      if (++n % 200 === 0) log(`  checked ${n}/${todo.length}`);
    }
  };
  await Promise.all([work(), work(), work(), work()]);
  log(`checked ${n}, no answer for ${failed}`);

  // 3. apply: wrong role with good confidence and no sent quotation -> bin; remember the supplier's domain
  const bad = await query<{ id: number; result: { role: string; conf: number; parties?: string[] } }>(
    `SELECT a.enquiry_id AS id, a.result FROM enquiry_audit a JOIN enquiries e ON e.id=a.enquiry_id
     WHERE e.binned_at IS NULL AND a.result->>'role' IN ('we_buy','other') AND (a.result->>'conf')::float >= 0.8
       AND NOT EXISTS (SELECT 1 FROM quotes q WHERE q.enquiry_id=e.id AND q.sent_at IS NOT NULL)
       AND NOT EXISTS (SELECT 1 FROM invoices i WHERE i.enquiry_id=e.id)`);
  let binned = 0, blockedN = 0;
  for (const b of bad) {
    await run("UPDATE enquiries SET duplicate_of=id, binned_at=now() WHERE id=$1", [b.id]);
    await run("UPDATE emails SET inbox_status='dismissed' WHERE enquiry_id=$1 AND inbox_status IN ('new','reply')", [b.id]);
    binned++;
    if (b.result.role === "we_buy") for (const a of b.result.parties ?? []) {
      const dom = a.split("@")[1];
      const pat = dom && !FREE.test(dom) ? dom : a;
      const ok = await query("INSERT INTO mail_block (pattern, reason) VALUES ($1,'supplier: we are the buyer') ON CONFLICT DO NOTHING RETURNING 1", [pat]);
      blockedN += ok.length;
    }
  }
  log(`moved to the bin: ${binned} (not customer business); senders now blocked from ever entering: ${blockedN}`);
  const keep = await query<{ n: number }>("SELECT count(*)::int n FROM enquiry_audit a JOIN enquiries e ON e.id=a.enquiry_id WHERE e.binned_at IS NULL AND a.result->>'role' IN ('we_buy','other')");
  log(`not customer business but kept (a quotation was sent or an invoice exists): ${keep[0]?.n ?? 0}`);
}
