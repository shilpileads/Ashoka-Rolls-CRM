// Reads the PDFs behind purchase orders and proforma invoices (number, date, amount, advance asked) with a small, cheap model.
// Only fills what is empty; never overwrites a number someone typed. App STOPPED.
//   npx tsx scripts/read-amounts.ts            -> counts only
//   npx tsx scripts/read-amounts.ts --apply    -> reads and writes
import fs from "node:fs";
import { query, run } from "../src/lib/db";
import { safeAttachmentPath } from "../src/lib/files";

const APPLY = process.argv.includes("--apply");
const MODEL = process.env.AMOUNT_MODEL ?? "claude-haiku-5-5";
const KEY = process.env.ANTHROPIC_API_KEY?.trim();

interface Row { id: number; kind: "po" | "pi"; path: string; no: string | null; amt: number | null; date: string | null }

const PROMPT = (k: "po" | "pi") => k === "po"
  ? `This is a purchase order sent to Ashoka Rolls LLP (a roller manufacturer in India) by a customer. Reply with ONE JSON object only: {"is_po":true|false,"po_no":string|null,"po_date":"YYYY-MM-DD"|null,"basic":number|null,"total":number|null,"currency":"INR"|"USD"|"EUR"|null}. "basic" is the order value before GST/tax, "total" the grand total including tax; numbers without commas; null if not shown. If it is not a purchase order (for example a drawing or a letter) set is_po false.`
  : `This is a proforma invoice from Ashoka Rolls LLP to a customer. Reply with ONE JSON object only: {"is_pi":true|false,"pi_no":string|null,"pi_date":"YYYY-MM-DD"|null,"total":number|null,"advance":number|null,"currency":"INR"|"USD"|"EUR"|null}. "total" is the grand total payable; "advance" the advance amount asked or stated as received, if any (else null); numbers without commas.`;

async function ask(path: string, kind: "po" | "pi"): Promise<Record<string, unknown> | null> {
  const buf = fs.readFileSync(path);
  if (buf.length > 12 * 1024 * 1024) return null;
  for (let attempt = 0; attempt < 4; attempt++) {
    const r = await fetch("https://api.anthropic.com/v1/messages", {
      method: "POST", headers: { "x-api-key": KEY!, "anthropic-version": "2023-06-01", "content-type": "application/json" },
      body: JSON.stringify({ model: MODEL, thinking: { type: /haiku/i.test(String(MODEL)) ? "disabled" : "between_tools" }, max_tokens: 400, messages: [{ role: "user", content: [
        { type: "document", source: { type: "base64", media_type: "application/pdf", data: buf.toString("base64") } }, { type: "text", text: PROMPT(kind) }] }] }),
      signal: AbortSignal.timeout(90_000),
    }).catch(() => null);
    if (!r) { await new Promise((x) => setTimeout(x, 3000)); continue; }
    if (r.status === 429 || r.status >= 500) { await new Promise((x) => setTimeout(x, 4000 * (attempt + 1))); continue; }
    if (!r.ok) return null;
    const j = (await r.json()) as { content?: { text?: string }[] };
    const t = (j.content ?? []).map((c) => c.text ?? "").join("");
    try { return JSON.parse(t.slice(t.indexOf("{"), t.lastIndexOf("}") + 1)); } catch { return null; }
  }
  return null;
}

const okDate = (s: unknown) => (typeof s === "string" && /^20(1[5-9]|2[0-7])-\d\d-\d\d$/.test(s) ? s : null);
const num = (v: unknown) => (typeof v === "number" && isFinite(v) && v > 0 ? v : null);

(async () => {
  await run("ALTER TABLE purchase_orders ADD COLUMN IF NOT EXISTS ai_read_at timestamptz");
  await run("ALTER TABLE proforma_invoices ADD COLUMN IF NOT EXISTS ai_read_at timestamptz");
  const rows = [
    ...(await query<Row>("SELECT id, 'po' AS kind, pdf_url AS path, po_no AS no, value AS amt, po_date::text AS date FROM purchase_orders WHERE pdf_url IS NOT NULL AND ai_read_at IS NULL AND (value IS NULL OR po_no IS NULL)")),
    ...(await query<Row>("SELECT id, 'pi' AS kind, pdf_url AS path, pi_no AS no, amount AS amt, pi_date::text AS date FROM proforma_invoices WHERE pdf_url IS NOT NULL AND ai_read_at IS NULL AND (amount IS NULL OR pi_no IS NULL OR advance_received IS NULL OR advance_received = 0)")),
  ].filter((r) => { const p = safeAttachmentPath(r.path); return p && fs.existsSync(p) && /[.]pdf$/i.test(p); });
  const mb = rows.reduce((t, r) => t + fs.statSync(safeAttachmentPath(r.path)!).size, 0) / 1e6;
  console.log(`PDFs to read: ${rows.filter((r) => r.kind === "po").length} POs + ${rows.filter((r) => r.kind === "pi").length} PIs, ${mb.toFixed(0)} MB, model ${MODEL}`);
  if (!APPLY) process.exit(0);
  if (!KEY) { console.error("No ANTHROPIC_API_KEY in the environment."); process.exit(1); }
  let done = 0, filled = 0, i = 0;
  const work = async () => {
    for (;;) {
      const r = rows[i++]; if (!r) return;
      const o = await ask(safeAttachmentPath(r.path)!, r.kind);
      done++;
      if (o && (r.kind === "po" ? o.is_po !== false : o.is_pi !== false)) {
        if (r.kind === "po") {
          const v = num(o.basic) ?? num(o.total);
          await run("UPDATE purchase_orders SET po_no=COALESCE(po_no,$2), value=COALESCE(value,$3), po_date=COALESCE($4::date, po_date), ai_read_at=now() WHERE id=$1", [r.id, typeof o.po_no === "string" ? o.po_no.slice(0, 60) : null, v, okDate(o.po_date)]);
          if (v) filled++;
        } else {
          const t = num(o.total);
          await run("UPDATE proforma_invoices SET pi_no=COALESCE(pi_no,$2), amount=COALESCE(amount,$3), pi_date=COALESCE($4::date, pi_date), advance_received=CASE WHEN COALESCE(advance_received,0)=0 THEN COALESCE($5, advance_received) ELSE advance_received END, ai_read_at=now() WHERE id=$1",
            [r.id, typeof o.pi_no === "string" ? o.pi_no.slice(0, 60) : null, t, okDate(o.pi_date), num(o.advance)]);
          if (t) filled++;
        }
      } else if (o) await run(`UPDATE ${r.kind === "po" ? "purchase_orders" : "proforma_invoices"} SET ai_read_at=now() WHERE id=$1`, [r.id]);
      if (done % 50 === 0) console.log(`  ${done}/${rows.length} read, ${filled} amounts found`);
    }
  };
  await Promise.all([work(), work(), work(), work()]);
  console.log(`finished: ${done} read, ${filled} amounts found`);
  process.exit(0);
})();
