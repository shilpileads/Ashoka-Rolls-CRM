// Re-reads every info@-only enquiry (and its PO / proforma / invoice records) with Claude and decides what is genuine.
// Step 1 (default): writes data/sales-triage.json, changes nothing.  Step 2 (--apply): hides what was judged not genuine, with an undo file.
import fs from "node:fs";
import path from "node:path";
import { getDb } from "../src/lib/db";

const KEY = process.env.ANTHROPIC_API_KEY?.trim();
const MODEL = process.env.ANTHROPIC_MODEL ?? "claude-sonnet-5-5";
const OUT = path.resolve(process.cwd(), "..", "data", "sales-triage.json");
const UNDO = path.resolve(process.cwd(), "..", "data", "sales-triage-undo.json");

const PROMPT = `Ashoka Rolls LLP makes, recoats, grinds and repairs industrial rolls (rubber/polyurethane/ceramic etc. rolls for paper mills and similar). Below are records built automatically from its info@ mailbox. For each item decide whether it is GENUINE business:
- "enquiry" is genuine ONLY if an outside customer is asking Ashoka for rolls, or for recoating / grinding / repair / a quotation for rolls (or a clear follow-up on such a request). NOT genuine: promotions, newsletters, tenders portals, vendor/supplier registration, someone selling to Ashoka, job applications, internal mails, bank/GST/tax/courier notices, generic greetings with no request, requests for things Ashoka does not make.
- "po" is genuine ONLY if it is a purchase order from a customer addressed to Ashoka for rolls/roll work. NOT genuine: Ashoka's own purchase orders to its suppliers, vendor registration, quotations sent by others, forwards between staff, unrelated attachments.
- "pi" (proforma) and "inv" (invoice) are genuine only if they are Ashoka's own proforma/invoice to a customer for roll work.
Reply with ONE JSON array and nothing else; one object per item: {"id":<id>,"enquiry":true|false,"po":true|false|null,"pi":true|false|null,"inv":true|false|null,"why":"<=8 words"}. Use null where the item has no such record.`;

async function ask(items: unknown[]): Promise<{ id: number; enquiry: boolean; po: boolean | null; pi: boolean | null; inv: boolean | null; why?: string }[]> {
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      const r = await fetch("https://api.anthropic.com/v1/messages", {
        method: "POST",
        headers: { "x-api-key": KEY!, "anthropic-version": "2023-06-01", "content-type": "application/json" },
        body: JSON.stringify({ model: MODEL, max_tokens: 4000, messages: [{ role: "user", content: `${PROMPT}\n\nITEMS:\n${JSON.stringify(items)}` }] }),
        signal: AbortSignal.timeout(120_000),
      });
      if (!r.ok) throw new Error(`${r.status} ${(await r.text()).slice(0, 160)}`);
      const j = (await r.json()) as { content?: { type: string; text?: string }[]; usage?: { input_tokens?: number; output_tokens?: number } };
      usage.i += j.usage?.input_tokens ?? 0; usage.o += j.usage?.output_tokens ?? 0;
      const t = (j.content ?? []).map((c) => c.text ?? "").join("");
      return JSON.parse(t.slice(t.indexOf("["), t.lastIndexOf("]") + 1));
    } catch (e) { if (attempt === 2) throw e; await new Promise((s) => setTimeout(s, 3000)); }
  }
  return [];
}
const usage = { i: 0, o: 0 };

(async () => {
  const db = await getDb();
  const apply = process.argv.includes("--apply");
  if (apply) {
    const res = JSON.parse(fs.readFileSync(OUT, "utf8")) as { id: number; enquiry: boolean; po: boolean | null; pi: boolean | null; inv: boolean | null }[];
    const undo = { enquiries: [] as number[], po: [] as unknown[], pi: [] as unknown[], inv: [] as unknown[], companies: [] as number[] };
    const bad = res.filter((x) => x.enquiry === false && x.po !== true && x.pi !== true && x.inv !== true).map((x) => x.id); // keep anything that carries a genuine PO / proforma / invoice
    const badSet = new Set(bad);
    // enquiries judged not genuine: hide as duplicates of themselves is not possible, so mark duplicate_of = id (existing soft-hide convention)
    const hid = await db.query<{ id: number }>("UPDATE enquiries SET duplicate_of=id WHERE id = ANY($1::int[]) AND duplicate_of IS NULL RETURNING id", [bad]);
    undo.enquiries = hid.rows.map((r) => r.id);
    // POs / proformas / invoices judged not genuine on enquiries we keep: remove those rows (saved for undo)
    for (const [flag, tbl, key] of [["po", "purchase_orders", "po"], ["pi", "proforma_invoices", "pi"], ["inv", "invoices", "inv"]] as const) {
      const ids = res.filter((x) => !badSet.has(x.id) && x[flag] === false).map((x) => x.id);
      const rows = await db.query(`DELETE FROM ${tbl} WHERE enquiry_id = ANY($1::int[]) RETURNING *`, [ids]);
      (undo as Record<string, unknown>)[key] = rows.rows;
    }
    // companies left with nothing real: hide
    const co = await db.query<{ id: number }>(
      `UPDATE clients c SET hidden=true, manual_hidden=true WHERE NOT c.hidden AND NOT c.in_tally
         AND EXISTS (SELECT 1 FROM emails m WHERE m.client_id=c.id AND m.mailbox='sales')
         AND NOT EXISTS (SELECT 1 FROM emails m WHERE m.client_id=c.id AND COALESCE(m.mailbox,'marketing')<>'sales')
         AND NOT EXISTS (SELECT 1 FROM enquiries e WHERE e.client_id=c.id AND e.duplicate_of IS NULL)
         AND NOT EXISTS (SELECT 1 FROM quotes q JOIN enquiries e ON e.id=q.enquiry_id WHERE e.client_id=c.id)
       RETURNING c.id`);
    undo.companies = co.rows.map((r) => r.id);
    fs.writeFileSync(UNDO, JSON.stringify(undo));
    console.log(`hidden enquiries ${undo.enquiries.length}; removed PO ${undo.po.length}, PI ${undo.pi.length}, invoices ${undo.inv.length}; hidden companies ${undo.companies.length}; undo -> ${UNDO}`);
    process.exit(0);
  }
  if (!KEY) throw new Error("no API key");
  const enqs = (await db.query<{ id: number; company: string; typ: string | null }>(
    `SELECT e.id, c.name AS company, e.enquiry_type AS typ FROM enquiries e JOIN clients c ON c.id=e.client_id
     WHERE e.duplicate_of IS NULL
       AND EXISTS (SELECT 1 FROM emails m WHERE m.enquiry_id=e.id AND m.mailbox='sales')
       AND NOT EXISTS (SELECT 1 FROM emails m WHERE m.enquiry_id=e.id AND COALESCE(m.mailbox,'marketing')<>'sales')
     ORDER BY e.id`)).rows;
  console.log(`${enqs.length} enquiries to read`);
  const results: { id: number }[] = fs.existsSync(OUT) ? JSON.parse(fs.readFileSync(OUT, "utf8")) : [];
  const seen = new Set(results.map((x) => x.id));
  const todo = enqs.filter((e) => !seen.has(e.id));
  console.log(`${results.length} already read, ${todo.length} left`);
  const B = 12;
  for (let i = 0; i < todo.length; i += B) {
    const items = [];
    for (const e of todo.slice(i, i + B)) {
      const mails = (await db.query<{ from_addr: string; direction: string; subject: string; body: string; att: boolean }>(
        `SELECT from_addr, direction, subject, left(regexp_replace(COALESCE(body_text,snippet,''),'\\s+',' ','g'),350) AS body, has_attachments AS att
         FROM emails WHERE enquiry_id=$1 ORDER BY sent_at LIMIT 3`, [e.id])).rows;
      const docs = async (sql: string) => (await db.query(sql, [e.id])).rows;
      items.push({
        id: e.id, company: e.company,
        mails: mails.map((m) => ({ from: m.from_addr, dir: m.direction, subject: m.subject, text: m.body, attachments: m.att })),
        po: await docs("SELECT po_no, value::float8 AS value FROM purchase_orders WHERE enquiry_id=$1 LIMIT 3"),
        pi: await docs("SELECT pi_no, amount::float8 AS amount FROM proforma_invoices WHERE enquiry_id=$1 LIMIT 3"),
        inv: await docs("SELECT invoice_no, amount::float8 AS amount FROM invoices WHERE enquiry_id=$1 LIMIT 3"),
      });
    }
    results.push(...((await ask(items)) as { id: number }[]));
    process.stdout.write(`${Math.min(i + B, todo.length)}/${todo.length}  tokens in ${usage.i} out ${usage.o}\n`);
    fs.writeFileSync(OUT, JSON.stringify(results, null, 1));
  }
  const r = results as unknown as { enquiry: boolean; po: boolean | null; pi: boolean | null; inv: boolean | null }[];
  console.log(`done. genuine enquiries ${r.filter((x) => x.enquiry).length}, not genuine ${r.filter((x) => !x.enquiry).length}; PO not genuine ${r.filter((x) => x.po === false).length}; PI ${r.filter((x) => x.pi === false).length}; invoices ${r.filter((x) => x.inv === false).length}`);
  process.exit(0);
})();
