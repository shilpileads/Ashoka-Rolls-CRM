// Read-only: the quotation mails that were sent but never became an enquiry, and which company each would go to.
// @ts-nocheck
import { getDb } from "../src/lib/db";
import fs from "node:fs";
(async () => {
  const db = await getDb();
  const q = async (s: string, p: unknown[] = []) => (await db.query<any>(s, p)).rows;
  const mails = await q(`SELECT gmail_msg_id, thread_id, sent_at::text s, mailbox, subject, to_addr, cc_addr FROM emails WHERE direction='out' AND classification IN ('quotation','revised_quotation') AND enquiry_id IS NULL ORDER BY sent_at`);
  const FREE = /^(gmail|yahoo|hotmail|outlook|rediffmail|ymail|live|aol|icloud|protonmail)\./i;
  const out: any[] = [];
  for (const m of mails) {
    const addrs = String(m.to_addr || "").split(/[,;]/).map((x) => (x.match(/[\w.+-]+@[\w.-]+\.\w+/) || [""])[0].toLowerCase()).filter((a) => a && !/ashokarolls|credflow|amdllp/.test(a));
    let client: any = null, how = "";
    for (const a of addrs) { const c = (await q(`SELECT c.id, c.name FROM contacts ct JOIN clients c ON c.id=ct.client_id WHERE lower(ct.email)=$1 AND NOT c.hidden AND NOT c.not_a_company ORDER BY c.in_tally DESC LIMIT 1`, [a]))[0]; if (c) { client = c; how = "contact email " + a; break; } }
    if (!client) for (const a of addrs) { const dom = a.split("@")[1]; if (!dom || FREE.test(dom)) continue; const c = (await q(`SELECT c.id, c.name, count(*) n FROM contacts ct JOIN clients c ON c.id=ct.client_id WHERE lower(ct.email) LIKE $1 AND NOT c.hidden AND NOT c.not_a_company GROUP BY c.id, c.name ORDER BY n DESC LIMIT 1`, ["%@" + dom]))[0]; if (c) { client = c; how = "same company domain @" + dom; break; } }
    out.push({ ...m, addrs, client, how });
  }
  const matched = out.filter((o) => o.client), unmatched = out.filter((o) => !o.client);
  const byThread = new Set(out.map((o) => o.thread_id || o.gmail_msg_id)).size;
  let md = `# Quotation mails that never became an enquiry\n\n${out.length} mails (${byThread} conversations). ${matched.length} match a company already in the app; ${unmatched.length} do not.\n\n## Match an existing company\n`;
  for (const o of matched) md += `- ${o.s.slice(0, 10)} [${o.mailbox}] ${String(o.subject).slice(0, 70)} -> ${o.client.name} (${o.how})\n`;
  md += `\n## No company found (would be created as a new lead, or left for you)\n`;
  for (const o of unmatched) md += `- ${o.s.slice(0, 10)} [${o.mailbox}] ${String(o.subject).slice(0, 70)} -> to ${o.addrs.join(", ") || "(no address)"}\n`;
  fs.writeFileSync("../data/orphan-quotes-proposal.md", md);
  console.log("mails", out.length, "conversations", byThread, "matched", matched.length, "unmatched", unmatched.length);
  console.log("by year:", JSON.stringify(out.reduce((a: any, o) => { const y = o.s.slice(0, 4); a[y] = (a[y] || 0) + 1; return a; }, {})));
  process.exit(0);
})();
