// READ-ONLY. For the four catch-all companies (R TECH 195, Rolls Mfrs 897, Rajesh Singh gmail 620, Ashoka Rolls LLP 899): who is really writing, and which company that probably is.
// Writes ../data/remap-proposal.md and prints it. Changes nothing.
import { query } from "../src/lib/db";
import fs from "node:fs";

const JUNK = [195, 897, 620, 899];
const FREE = /^(gmail|hotmail|yahoo|ymail|rediffmail|outlook|live|aol|icloud|proton|126|139|163|qq|jio|sify|vsnl|yahoo\.co|yahoo\.in|yahoo\.com)/i;
const OWN = /(ashokarolls|ashokaroll1|ashokapulp|amdllp)/i;
const key = process.env.ANTHROPIC_API_KEY?.trim();

type Row = { junk: number; who: string; free: boolean; n: number; enq: number[]; names: string[]; subjects: string[]; known?: string; guess?: string };

async function ai(items: { id: string; who: string; names: string[]; subjects: string[] }[]): Promise<Record<string, string>> {
  if (!key || !items.length) return {};
  const out: Record<string, string> = {};
  for (let i = 0; i < items.length; i += 20) {
    const chunk = items.slice(i, i + 20);
    try {
      const r = await fetch("https://api.anthropic.com/v1/messages", {
        method: "POST", headers: { "x-api-key": key, "anthropic-version": "2023-06-01", "content-type": "application/json" },
        body: JSON.stringify({ model: process.env.ANTHROPIC_JUDGE_MODEL?.trim() || "claude-haiku-4-5-20251001", max_tokens: 2500, messages: [{ role: "user", content:
          `Ashoka Rolls LLP (industrial roll maker, India) has mails from these senders. For each, give the most likely COMPANY name the sender works for, from the email domain, the sender names and the subjects (e.g. "upic.ae" -> "United Paper Industries Co (UPIC), UAE"). If it is clearly not a customer or supplier company (a bank, a bulk-mail service, an individual), say so in the name field like "NOT A COMPANY: bank". If you are not sure say "unsure: " plus your best guess.\nReply with ONE JSON array only: [{"id":"...","company":"..."}]\n\nITEMS:\n${JSON.stringify(chunk)}` }] }),
        signal: AbortSignal.timeout(90_000),
      });
      const j = (await r.json()) as { content?: { text?: string }[] };
      const t = (j.content ?? []).map((c) => c.text ?? "").join("");
      for (const o of JSON.parse(t.slice(t.indexOf("["), t.lastIndexOf("]") + 1))) out[o.id] = String(o.company ?? "");
    } catch { /* leave unguessed */ }
  }
  return out;
}

(async () => {
  const rows: Row[] = [];
  const junkNames = new Map((await query<{ id: number; name: string }>("SELECT id, name FROM clients WHERE id = ANY($1::int[])", [JUNK])).map((c) => [c.id, c.name]));
  for (const cid of JUNK) {
    const mails = await query<{ gmail_msg_id: string; direction: string; from_addr: string | null; from_name: string | null; to_addr: string | null; subject: string | null; enquiry_id: number | null }>(
      "SELECT gmail_msg_id, direction, from_addr, from_name, to_addr, subject, enquiry_id FROM emails WHERE client_id=$1", [cid]);
    const g = new Map<string, Row>();
    for (const m of mails) {
      const addr = ((m.direction === "in" ? m.from_addr : (m.to_addr ?? "").split(",")[0]) ?? "").trim().toLowerCase();
      if (!addr.includes("@") || OWN.test(addr)) continue;
      const dom = addr.split("@")[1];
      const free = FREE.test(dom);
      const who = free ? addr : dom;
      const r = g.get(who) ?? { junk: cid, who, free, n: 0, enq: [], names: [], subjects: [] };
      r.n++;
      if (m.enquiry_id && !r.enq.includes(m.enquiry_id)) r.enq.push(m.enquiry_id);
      if (m.from_name && m.direction === "in" && !r.names.includes(m.from_name) && r.names.length < 2) r.names.push(m.from_name);
      const s = (m.subject ?? "").replace(/^(re|fwd?|aw)\s*:\s*/gi, "").slice(0, 60);
      if (s && !r.subjects.includes(s) && r.subjects.length < 2) r.subjects.push(s);
      g.set(who, r);
    }
    for (const r of g.values()) if (r.n >= (r.free ? 5 : 3)) rows.push(r);
  }
  // does this sender / domain already belong to a proper company?
  for (const r of rows) {
    const q = r.free
      ? await query<{ name: string; id: number; n: number }>(`SELECT c.name, c.id, count(*)::int n FROM contacts k JOIN clients c ON c.id=k.client_id WHERE lower(k.email)=$1 AND c.id<>ALL($2::int[]) GROUP BY 1,2 ORDER BY n DESC LIMIT 1`, [r.who, JUNK])
      : await query<{ name: string; id: number; n: number }>(`SELECT c.name, c.id, count(*)::int n FROM (SELECT client_id FROM contacts WHERE lower(split_part(email,'@',2))=$1 UNION ALL SELECT client_id FROM emails WHERE lower(split_part(from_addr,'@',2))=$1) x JOIN clients c ON c.id=x.client_id WHERE c.id<>ALL($2::int[]) AND NOT c.hidden GROUP BY 1,2 ORDER BY n DESC LIMIT 1`, [r.who, JUNK]);
    if (q[0]) r.known = `#${q[0].id} ${q[0].name}`;
  }
  const need = rows.filter((r) => !r.known);
  const g = await ai(need.map((r) => ({ id: `${r.junk}|${r.who}`, who: r.who, names: r.names, subjects: r.subjects })));
  for (const r of need) r.guess = g[`${r.junk}|${r.who}`] ?? "";
  rows.sort((a, b) => a.junk - b.junk || b.n - a.n);

  let md = "# Who is really writing, in the four catch-all companies\n\n";
  for (const cid of JUNK) {
    const part = rows.filter((r) => r.junk === cid);
    md += `\n## ${junkNames.get(cid)} (#${cid}): ${part.length} senders\n\n| mails | sender / domain | enquiries | proposed company | how sure |\n|---|---|---|---|---|\n`;
    for (const r of part) md += `| ${r.n} | ${r.who}${r.names[0] ? ` (${r.names[0]})` : ""} | ${r.enq.slice(0, 4).join(", ")}${r.enq.length > 4 ? ` +${r.enq.length - 4}` : ""} | ${r.known ?? (r.guess || "?")} | ${r.known ? "already in your records" : "AI guess from domain + subjects"} |\n`;
  }
  fs.writeFileSync("../data/remap-proposal.md", md);
  console.log(md);
  process.exit(0);
})();
