// @ts-nocheck
// Applies the approved remap of the four catch-all companies (R TECH 195, Rolls Mfrs 897, Rajesh Singh gmail 620, Ashoka Rolls LLP 899).
// Steps: (1) senders that are already a proper company, except the ones the user found wrong; (2) senders that are not companies lose their company;
// (3) new companies are added as leads; (4) contacts and enquiries follow their mails. Everything is written to an undo file first.
import { getDb } from "../src/lib/db";
import fs from "node:fs";

const JUNK = [195, 897, 620, 899];
const FREE = /^(gmail|hotmail|yahoo|ymail|rediffmail|outlook|live|aol|icloud|proton|126|139|163|qq|jio|sify|vsnl|yahoo\.co|yahoo\.in|yahoo\.com)/i;
const OWN = /(ashokarolls|ashokaroll1|ashokapulp|amdllp)/i;
const key = process.env.ANTHROPIC_API_KEY?.trim();

// the user's corrections to what the records said
const NEW_NAMED: Record<string, string> = { "voith.com": "Voith", "rayanapaper.com": "Rayana Paper", "arvindrubber.com": "Arvind Rubber", "sidharthpapers.com": "Sidharth Papers", "pethex.com": "Pethex" };
const NOT_COMPANY = new Set(["committedcargo.com", "credflow.in", "credflow.co", "idbi.co.in", "yoderbrothersmachinery.com", "exapro.eu", "exapro.com", "ippta.co", "tollgroup.com", "freightmartlogistics.com", "in.airtel.com", "kargo-league.com", "d365techies.com", "maitrixinfotech.com", "innovativezoneindia.com", "channel.machineseeker.com"]);
const SKIP = new Set(["ibnbd.net", "upic.ae", "sukraft.com", "basf.com", "creativepapermills.com", "bgppl.com", "juergens.net", "drkumar.co.in"]);
const NOT_CUSTOMER = /(logistic|freight|courier|software|it services|association|bank|telecom|media|magazine|marketplace|used machinery|machinery supplier|government)/i;
const FOREIGN = /(russia|uae|iran|bangladesh|usa|germany|lebanon|europe|qatar|oman|saudi|egypt|nepal|sri lanka|china|turkey|indonesia)/i;

async function guesses(items: { id: string; who: string; names: string[]; subjects: string[] }[]): Promise<Record<string, string>> {
  if (!key || !items.length) return {};
  const out: Record<string, string> = {};
  for (let i = 0; i < items.length; i += 20) {
    const chunk = items.slice(i, i + 20);
    try {
      const r = await fetch("https://api.anthropic.com/v1/messages", {
        method: "POST", headers: { "x-api-key": key, "anthropic-version": "2023-06-01", "content-type": "application/json" },
        body: JSON.stringify({ model: process.env.ANTHROPIC_JUDGE_MODEL?.trim() || "claude-haiku-4-5-20251001", max_tokens: 2500, messages: [{ role: "user", content:
          `Ashoka Rolls LLP (industrial roll maker, India) has mails from these senders. For each, give the most likely COMPANY name the sender works for, from the email domain, the sender names and the subjects. If it is clearly not a customer or supplier company (a bank, a bulk-mail service, an individual), say "NOT A COMPANY: why". If not sure say "unsure: best guess".\nReply with ONE JSON array only: [{"id":"...","company":"..."}]\n\nITEMS:\n${JSON.stringify(chunk)}` }] }),
        signal: AbortSignal.timeout(90_000),
      });
      const j = (await r.json()) as { content?: { text?: string }[] };
      const t = (j.content ?? []).map((c) => c.text ?? "").join("");
      for (const o of JSON.parse(t.slice(t.indexOf("["), t.lastIndexOf("]") + 1))) out[o.id] = String(o.company ?? "");
    } catch { /* unguessed senders are skipped */ }
  }
  return out;
}

(async () => {
  const db = await getDb();
  const q = async (sql: string, p: unknown[] = []) => (await db.query<any>(sql, p)).rows;
  const undo: any = { mails: [], enquiries: [], contacts: [], documents: [], newClients: [] };

  // ---- who is writing, per catch-all company
  type G = { junk: number; who: string; free: boolean; n: number; names: string[]; subjects: string[]; mids: string[]; target?: number | null; why?: string };
  const groups: G[] = [];
  for (const cid of JUNK) {
    const mails = await q("SELECT gmail_msg_id, direction, from_addr, from_name, to_addr, subject FROM emails WHERE client_id=$1", [cid]);
    const g = new Map<string, G>();
    for (const m of mails) {
      const addr = ((m.direction === "in" ? m.from_addr : (m.to_addr ?? "").split(",")[0]) ?? "").trim().toLowerCase();
      if (!addr.includes("@") || OWN.test(addr)) continue;
      const dom = addr.split("@")[1], free = FREE.test(dom), who = free ? addr : dom;
      const r = g.get(who) ?? { junk: cid, who, free, n: 0, names: [], subjects: [], mids: [] };
      r.n++; r.mids.push(m.gmail_msg_id);
      if (m.from_name && m.direction === "in" && !r.names.includes(m.from_name) && r.names.length < 2) r.names.push(m.from_name);
      const s = (m.subject ?? "").replace(/^(re|fwd?|aw)\s*:\s*/gi, "").slice(0, 60);
      if (s && !r.subjects.includes(s) && r.subjects.length < 2) r.subjects.push(s);
      g.set(who, r);
    }
    for (const r of g.values()) if (r.n >= (r.free ? 5 : 3)) groups.push(r);
  }
  // ---- the proper company, when your records already have one
  const bag: G[] = [];
  for (const r of groups) {
    const known = r.free
      ? await q(`SELECT c.id FROM contacts k JOIN clients c ON c.id=k.client_id WHERE lower(k.email)=$1 AND c.id<>ALL($2::int[]) AND NOT c.hidden GROUP BY 1 ORDER BY count(*) DESC LIMIT 1`, [r.who, JUNK])
      : await q(`SELECT c.id FROM (SELECT client_id FROM contacts WHERE lower(split_part(email,'@',2))=$1 UNION ALL SELECT client_id FROM emails WHERE lower(split_part(from_addr,'@',2))=$1) x JOIN clients c ON c.id=x.client_id WHERE c.id<>ALL($2::int[]) AND NOT c.hidden GROUP BY 1 ORDER BY count(*) DESC LIMIT 1`, [r.who, JUNK]);
    if (SKIP.has(r.who)) { r.why = "skipped (left for a person)"; continue; }
    if (NOT_COMPANY.has(r.who)) { r.target = null; r.why = "not a company"; continue; }
    if (NEW_NAMED[r.who]) { bag.push(r); continue; }
    if (known[0]) { r.target = known[0].id; r.why = "existing company"; continue; }
    bag.push(r);
  }
  const g = await guesses(bag.filter((r) => !NEW_NAMED[r.who]).map((r) => ({ id: `${r.junk}|${r.who}`, who: r.who, names: r.names, subjects: r.subjects })));
  let created = 0;
  await db.query("BEGIN");
  try {
    for (const r of bag) {
      const name = NEW_NAMED[r.who] ?? (g[`${r.junk}|${r.who}`] ?? "");
      if (!name || /^unsure/i.test(name) || /^\?/.test(name)) { r.why = `skipped (${name || "no guess"})`; continue; }
      if (/^NOT A COMPANY/i.test(name) || NOT_CUSTOMER.test(name)) { r.target = null; r.why = `not a company (${name.slice(0, 40)})`; continue; }
      const clean = name.replace(/\s*\(.*?\)\s*/g, " ").replace(/\s+/g, " ").trim();
      const ex = await q("SELECT id FROM clients WHERE lower(name)=lower($1) AND NOT hidden LIMIT 1", [clean]);
      let id = ex[0]?.id;
      if (!id) {
        id = (await q("INSERT INTO clients (name, customer_type, market_type, name_ok, in_tally) VALUES ($1,'New Prospect',$2,true,false) RETURNING id", [clean, FOREIGN.test(name) ? "Export" : "Domestic"]))[0].id;
        undo.newClients.push(id); created++;
      }
      r.target = id; r.why = `new lead: ${clean}`;
    }
    // ---- mails
    const target = new Map<string, number | null>();
    for (const r of groups) if (r.target !== undefined) for (const m of r.mids) target.set(m, r.target);
    const ids = [...target.keys()];
    const prev = await q("SELECT gmail_msg_id, client_id FROM emails WHERE gmail_msg_id = ANY($1::text[])", [ids]);
    for (const p of prev) undo.mails.push({ id: p.gmail_msg_id, client_id: p.client_id });
    for (const r of groups) if (r.target !== undefined) await db.query("UPDATE emails SET client_id=$2 WHERE gmail_msg_id = ANY($1::text[])", [r.mids, r.target]);
    // ---- enquiries: each follows the company most of its outside mail came from
    const enq = await q("SELECT id, client_id FROM enquiries WHERE client_id = ANY($1::int[])", [JUNK]);
    let movedEnq = 0; const leftEnq: number[] = [];
    for (const e of enq) {
      const mm = await q("SELECT gmail_msg_id FROM emails WHERE enquiry_id=$1 AND direction='in'", [e.id]);
      const cnt = new Map<number, number>(); let tot = 0;
      for (const m of mm) { const t = target.get(m.gmail_msg_id); tot++; if (t) cnt.set(t, (cnt.get(t) ?? 0) + 1); }
      const best = [...cnt.entries()].sort((a, b) => b[1] - a[1])[0];
      if (best && tot && best[1] / tot >= 0.7) {
        undo.enquiries.push({ id: e.id, client_id: e.client_id });
        await db.query("UPDATE enquiries SET client_id=$2 WHERE id=$1", [e.id, best[0]]);
        const dd = await q("SELECT id, client_id FROM documents WHERE enquiry_id=$1 AND client_id IS DISTINCT FROM $2", [e.id, best[0]]);
        for (const d of dd) undo.documents.push(d);
        await db.query("UPDATE documents SET client_id=$2 WHERE enquiry_id=$1", [e.id, best[0]]);
        movedEnq++;
      } else leftEnq.push(e.id);
    }
    // ---- contacts follow their domain / address
    let movedCon = 0;
    const cons = await q("SELECT id, client_id, email FROM contacts WHERE client_id = ANY($1::int[]) AND email LIKE '%@%'", [JUNK]);
    for (const c of cons) {
      const em = c.email.toLowerCase(), dom = em.split("@")[1];
      const r = groups.find((x) => x.junk === c.client_id && (x.free ? x.who === em : x.who === dom) && x.target);
      if (r?.target) { undo.contacts.push({ id: c.id, client_id: c.client_id }); await db.query("UPDATE contacts SET client_id=$2 WHERE id=$1", [c.id, r.target]); movedCon++; }
    }
    await db.query("COMMIT");
    fs.writeFileSync("../data/remap-undo-2026-10-29.json", JSON.stringify(undo));
    const tally = (f: (r: G) => boolean) => groups.filter(f).reduce((a, r) => a + r.n, 0);
    console.log(`senders ${groups.length}: existing company ${groups.filter((r) => r.why === "existing company").length} (${tally((r) => r.why === "existing company")} mails) | new leads ${created} | not companies ${groups.filter((r) => /not a company/.test(r.why ?? "")).length} (${tally((r) => /not a company/.test(r.why ?? ""))} mails) | left for you ${groups.filter((r) => /skipped/.test(r.why ?? "")).length}`);
    console.log(`mails re-pointed ${undo.mails.length} | enquiries moved ${movedEnq} | enquiries left (mixed senders) ${leftEnq.length}: ${leftEnq.join(",")} | contacts moved ${movedCon}`);
    console.log("SKIPPED:", groups.filter((r) => /skipped/.test(r.why ?? "")).map((r) => `${r.who}(${r.n}) ${r.why}`).join(" | "));
    console.log("NEW LEADS:", groups.filter((r) => /^new lead/.test(r.why ?? "")).map((r) => r.why!.replace("new lead: ", "")).filter((v, i, a) => a.indexOf(v) === i).join(" | "));
    console.log("LEFT IN CATCH-ALLS:", JSON.stringify(await q("SELECT c.id, c.name, (SELECT count(*)::int FROM enquiries WHERE client_id=c.id) enq, (SELECT count(*)::int FROM emails WHERE client_id=c.id) mails, (SELECT count(*)::int FROM contacts WHERE client_id=c.id) contacts FROM clients c WHERE c.id = ANY($1::int[])", [JUNK])));
  } catch (e) { await db.query("ROLLBACK"); console.log("FAILED, nothing changed:", String((e as Error).message)); }
  process.exit(0);
})();
