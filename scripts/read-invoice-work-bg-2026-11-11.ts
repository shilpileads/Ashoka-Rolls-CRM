// BACKGROUND READER (needs no database, the app can stay up): reads each candidate tax invoice PDF with the AI and appends the answer to data/invoice-work-results-2026-11-11.jsonl. Resumable: it skips invoices already answered.
// Input: data/invoice-work-candidates-2026-11-11.json (made by read-invoice-work-2026-11-11.ts with DUMP=1). Nothing is written to the app here; the answers are applied by apply-invoice-work-2026-11-11.ts.
// @ts-nocheck
import fs from "fs";
for (const l of fs.readFileSync("C:/AshokaRolls/app/.env.local", "utf8").split(String.fromCharCode(10))) { const m = l.trim().match(/^([A-Z0-9_]+)=(.*)$/); if (m && !process.env[m[1]]) process.env[m[1]] = m[2].replace(/^"|"$/g, ""); }
const KINDS = ["Recoating", "Grinding", "Repair", "Recoating + Grinding", "Recoating + Repair", "Grinding + Repair", "Recoating + Grinding + Repair"];
const OUT = "C:/AshokaRolls/data/invoice-work-results-2026-11-11.jsonl";
const cand = JSON.parse(fs.readFileSync("C:/AshokaRolls/data/invoice-work-candidates-2026-11-11.json", "utf8"));
const done = new Set<number>(fs.existsSync(OUT) ? fs.readFileSync(OUT, "utf8").split(String.fromCharCode(10)).filter(Boolean).map((l) => JSON.parse(l).id) : []);
const todo = cand.filter((c) => !done.has(c.id));
const key = process.env.ANTHROPIC_API_KEY, model = process.env.ANTHROPIC_MODEL || "claude-sonnet-5-5";
const PROMPT = `This is a GST tax invoice issued by Ashoka Rolls LLP (it makes NEW industrial rollers and does JOBWORK on a customer's own rolls). Read ONLY the invoice's item lines (description of goods / services); ignore the letterhead, our company description, bank details and terms. ` +
  `If this document is not a tax invoice (a ledger statement, a list of invoices, a letter), answer {"work":null,"jobwork_kind":null,"evidence":""}. ` +
  `Reply with ONE JSON object: {"work":"new_roll"|"jobwork"|null,"jobwork_kind":null,"evidence":""}. "jobwork" = recoating / coating / re-covering / grinding / repair / journal or shaft or bearing-seat work / balancing on the CUSTOMER'S OWN roll (a coating of a customer's felt roll, press roll, wire roll is job work). "new_roll" ONLY when the items are new rollers or goods being supplied (a new roll with a price, supply of rollers). ` +
  `"jobwork_kind" only for jobwork and only when the item lines name the job: exactly one of ${KINDS.join(" | ")} (coating = Recoating; journal / shaft / bearing sheet repair = Repair; balancing alone is none of the three: null). "evidence" = the item description copied word for word. If the items do not say, use null and empty evidence. Never infer from our letterhead.`;
let i = 0, n = 0;
async function worker() {
  while (i < todo.length) {
    const c = todo[i++]; let out: any = null;
    try {
      const r = await fetch("https://api.anthropic.com/v1/messages", { method: "POST", headers: { "x-api-key": key, "anthropic-version": "2023-06-01", "content-type": "application/json" }, signal: AbortSignal.timeout(120000),
        body: JSON.stringify({ model, max_tokens: 500, messages: [{ role: "user", content: [{ type: "document", source: { type: "base64", media_type: "application/pdf", data: fs.readFileSync(c.file).toString("base64") } }, { type: "text", text: PROMPT }] }] }) });
      if (r.ok) { const j = await r.json(); const t = (j.content ?? []).map((x) => x.text ?? "").join(""); out = JSON.parse(t.slice(t.indexOf("{"), t.lastIndexOf("}") + 1)); }
      else if (r.status === 429 || r.status >= 500) { i--; await new Promise((x) => setTimeout(x, 15000)); continue; }
    } catch { /* leave unanswered: it is retried on the next run */ continue; }
    fs.appendFileSync(OUT, JSON.stringify({ id: c.id, no: c.invoice_no, enq: c.enquiry_id, file: c.name, out }) + String.fromCharCode(10)); n++;
    if (n % 25 === 0) console.log(new Date().toISOString().slice(11, 19), "answered", n, "of", todo.length);
  }
}
(async () => { console.log("to read:", todo.length, "(already answered:", done.size + ")"); await Promise.all([1, 2, 3, 4, 5, 6].map(() => worker())); console.log("FINISHED", n); })();
