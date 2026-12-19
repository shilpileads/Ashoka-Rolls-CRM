// Cleans the company list: a sentence, a signature line or a web address is not a company. For each one the AI reads who actually wrote (e-mail addresses, subjects, signature)
// and says which real company it is; the record is then merged into that company if we already have it, or renamed if we do not. App STOPPED.
//   npx tsx --env-file=.env.local scripts/fix-company-names.ts           -> asks the AI and prints the decisions, changes nothing
//   npx tsx --env-file=.env.local scripts/fix-company-names.ts --apply   -> carries them out (undo file written first)
import fs from "node:fs";
import { query, run } from "../src/lib/db";
import { mergeClients } from "../src/lib/tally";

const APPLY = process.argv.includes("--apply");
const MODEL = "claude-haiku-5-5";
const KEY = process.env.ANTHROPIC_API_KEY?.trim();
const norm = (s: string) => s.toLowerCase().replace(/\b(pvt|private|ltd|limited|llp|llc|co|company|inc|corp|corporation|the|m\/s)\b/g, " ").replace(/[^a-z0-9]/g, "");

const BAD = "^(we |our |dear |please |pl\\. |is the |this is |my name|greetings|i represent|can you|stock for|the price|works\\*|of |for |hi |hello |to |from |re:|fwd)|[:?@*]|\\m(we are|we have|would like|please|attached|catalogue|inquiries|i am|company profile)\\M|\\.(com|in|net|ru|org|eg|ae|de|cn|co|sa|uk|pk|bd|tr|it|fr|es)(\\M|$)";

async function ask(prompt: string): Promise<Record<string, unknown> | null> {
  for (let i = 0; i < 3; i++) {
    const r = await fetch("https://api.anthropic.com/v1/messages", {
      method: "POST", headers: { "x-api-key": KEY!, "anthropic-version": "2023-06-01", "content-type": "application/json" },
      body: JSON.stringify({ model: MODEL, thinking: { type: "disabled" }, max_tokens: 300, messages: [{ role: "user", content: prompt }] }), signal: AbortSignal.timeout(60_000),
    }).catch(() => null);
    if (!r || r.status === 429 || r.status >= 500) { await new Promise((x) => setTimeout(x, 3000)); continue; }
    if (!r.ok) return null;
    const j = (await r.json()) as { content?: { text?: string }[] };
    const t = (j.content ?? []).map((c) => c.text ?? "").join("");
    try { return JSON.parse(t.slice(t.indexOf("{"), t.lastIndexOf("}") + 1)); } catch { return null; }
  }
  return null;
}

(async () => {
  await run("CREATE TABLE IF NOT EXISTS client_fix_ai (client_id int PRIMARY KEY, result jsonb NOT NULL, made_at timestamptz DEFAULT now())");
  const cands = await query<{ id: number; name: string; in_tally: boolean; enq: number; inv: number }>(
    `SELECT c.id, c.name, c.in_tally,
            (SELECT count(*) FROM enquiries e WHERE e.client_id=c.id AND e.binned_at IS NULL)::int enq,
            (SELECT count(*) FROM invoices i JOIN enquiries e ON e.id=i.enquiry_id WHERE e.client_id=c.id)::int inv
     FROM clients c WHERE NOT c.hidden AND NOT c.in_tally AND (c.name ~* $1 OR length(c.name) > 70 OR length(c.name) < 4) ORDER BY 4 DESC`, [BAD]);
  console.log("records that are not proper company names:", cands.length);

  const todo: typeof cands = [];
  for (const c of cands) if (!(await query("SELECT 1 FROM client_fix_ai WHERE client_id=$1", [c.id])).length) todo.push(c);
  let i = 0, n = 0;
  const work = async () => {
    for (;;) {
      const c = todo[i++]; if (!c) return;
      const ppl = await query<{ email: string; name: string | null }>("SELECT email, name FROM contacts WHERE client_id=$1 AND email IS NOT NULL LIMIT 4", [c.id]);
      const ms = await query<{ from_name: string | null; from_addr: string | null; subject: string | null; tail: string | null; direction: string }>(
        "SELECT from_name, from_addr, subject, right(body_text, 350) tail, direction FROM emails WHERE client_id=$1 ORDER BY sent_at DESC LIMIT 4", [c.id]);
      const r = await ask(`Ashoka Rolls LLP (roller maker, India) has a company record called "${c.name}". That is not a proper company name: it may be a sentence, a signature line or a web address.
Work out who the real counterparty is from this evidence and answer with ONE JSON object only: {"kind":"company"|"not_company","name":"<proper company name as the firm writes it, or null>","conf":0..1,"why":"<=10 words"}.
- "company": a real firm that buys rolls or roll services from Ashoka, or enquires about them. Give its proper name (from the e-mail domain, signature or subject).
- "not_company": a supplier selling to Ashoka, a marketplace, newsletter, bank, logistics or spam, or you cannot tell.
Contacts: ${ppl.map((p) => `${p.name ?? ""} <${p.email}>`).join("; ") || "none"}
Mails: ${ms.map((m) => `[${m.direction}] ${m.from_name ?? ""} <${m.from_addr ?? ""}> | ${m.subject ?? ""} | ${(m.tail ?? "").replace(/\s+/g, " ")}`).join("\n")}`);
      if (r && typeof r.kind === "string") await run("INSERT INTO client_fix_ai (client_id, result) VALUES ($1,$2) ON CONFLICT (client_id) DO UPDATE SET result=$2", [c.id, JSON.stringify(r)]);
      if (++n % 25 === 0) console.log(`  asked ${n}/${todo.length}`);
    }
  };
  await Promise.all([work(), work(), work(), work()]);

  const all = await query<{ id: number; name: string }>("SELECT id, name FROM clients WHERE NOT hidden");
  const alias = await query<{ client_id: number; alias: string }>("SELECT client_id, alias FROM client_aliases");
  const byName = new Map<string, number>();
  for (const c of all) byName.set(norm(c.name), c.id);
  for (const a of alias) if (!byName.has(norm(a.alias))) byName.set(norm(a.alias), a.client_id);

  type Plan = { id: number; from: string; action: "merge" | "rename" | "hide" | "skip"; to?: number; toName?: string; why: string; enq: number };
  const plan: Plan[] = [];
  for (const c of cands) {
    const r = (await query<{ result: { kind: string; name: string | null; conf: number; why: string } }>("SELECT result FROM client_fix_ai WHERE client_id=$1", [c.id]))[0]?.result;
    if (!r) { plan.push({ id: c.id, from: c.name, action: "skip", why: "no answer", enq: c.enq }); continue; }
    if (c.inv > 0) { plan.push({ id: c.id, from: c.name, action: "skip", why: "has invoices", enq: c.enq }); continue; }
    if (/^we (offered|are|provide)/i.test(c.name)) { plan.push({ id: c.id, from: c.name, action: "skip", why: "a sales pitch, not a customer", enq: c.enq }); continue; }
    if (r.kind === "company" && r.name && (r.conf ?? 0) >= 0.7) {
      const hit = byName.get(norm(r.name));
      if (hit && hit !== c.id) plan.push({ id: c.id, from: c.name, action: "merge", to: hit, toName: all.find((x) => x.id === hit)?.name ?? r.name, why: r.why, enq: c.enq });
      else plan.push({ id: c.id, from: c.name, action: "rename", toName: r.name, why: r.why, enq: c.enq });
    } else if (r.kind === "not_company" && (r.conf ?? 0) >= 0.7) {
      // never hide a company we sent a quotation or an offer to: that is a real prospect with a bad name
      const sent = (await query<{ n: number }>("SELECT count(*)::int n FROM quotes q JOIN enquiries e ON e.id=q.enquiry_id WHERE e.client_id=$1 AND (q.sent_at IS NOT NULL OR q.status='sent')", [c.id]))[0].n;
      if (sent > 0 || /outbound|ashoka is the|ashoka's own|only ashoka/i.test(r.why)) plan.push({ id: c.id, from: c.name, action: "skip", why: `we wrote to them (${r.why})`, enq: c.enq });
      else plan.push({ id: c.id, from: c.name, action: "hide", why: r.why, enq: c.enq });
    }
    else plan.push({ id: c.id, from: c.name, action: "skip", why: `unsure (${r.why})`, enq: c.enq });
  }
  const by: Record<string, number> = {};
  for (const p of plan) by[p.action] = (by[p.action] ?? 0) + 1;
  console.log(JSON.stringify(by));
  for (const p of plan) console.log(`${p.action.padEnd(6)} ${String(p.enq).padStart(3)}enq | ${p.from.slice(0, 55).padEnd(55)} -> ${p.toName ?? ""} ${p.action === "hide" ? "(" + p.why + ")" : ""}`);
  if (!APPLY) process.exit(0);

  const undo: unknown[] = [];
  for (const p of plan) {
    if (p.action === "merge" && p.to) {
      undo.push({ ...p, enquiries: (await query<{ id: number }>("SELECT id FROM enquiries WHERE client_id=$1", [p.id])).map((e) => e.id) });
      await mergeClients(p.id, p.to);
    } else if (p.action === "rename" && p.toName) {
      undo.push({ ...p });
      const same = (await query<{ id: number }>("SELECT id FROM clients WHERE lower(name)=lower($2) AND id<>$1 LIMIT 1", [p.id, p.toName]))[0];
      if (same) await mergeClients(p.id, same.id); // that company already exists under exactly this name
      else await run("UPDATE clients SET name=$2, name_ok=true WHERE id=$1", [p.id, p.toName]);
    } else if (p.action === "hide") {
      const enqs = await query<{ id: number }>("SELECT id FROM enquiries WHERE client_id=$1 AND binned_at IS NULL", [p.id]);
      undo.push({ ...p, enquiries: enqs.map((e) => e.id) });
      for (const e of enqs) await run("UPDATE enquiries SET duplicate_of=id, binned_at=now() WHERE id=$1", [e.id]);
      await run("UPDATE emails SET inbox_status='dismissed' WHERE client_id=$1 AND inbox_status IN ('new','reply','triage')", [p.id]);
      await run("UPDATE clients SET hidden=true, not_a_company=true WHERE id=$1", [p.id]);
    }
  }
  // two records that now carry the same name are one company
  const vis = await query<{ id: number; name: string; in_tally: boolean; enq: number }>("SELECT c.id, c.name, c.in_tally, (SELECT count(*) FROM enquiries e WHERE e.client_id=c.id)::int enq FROM clients c WHERE NOT c.hidden");
  const groups = new Map<string, typeof vis>();
  for (const c of vis) { const k = norm(c.name); if (k.length >= 4) (groups.get(k) ?? groups.set(k, []).get(k)!).push(c); }
  let dup = 0;
  for (const g of groups.values()) {
    if (g.length < 2 || g.filter((x) => x.in_tally).length > 1) continue;
    g.sort((a, b) => Number(b.in_tally) - Number(a.in_tally) || b.enq - a.enq);
    for (const x of g.slice(1)) { undo.push({ action: "merge-duplicate", id: x.id, to: g[0].id, from: x.name }); await mergeClients(x.id, g[0].id); dup++; }
  }
  console.log("duplicates merged:", dup);
  fs.writeFileSync("../data/company-names-undo-2026-10-25.json", JSON.stringify(undo));
  console.log("applied", undo.length);
  process.exit(0);
})();
