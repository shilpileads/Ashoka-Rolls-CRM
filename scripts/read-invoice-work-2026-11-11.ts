// Reads the REAL tax invoice (the PDF mailed to the client) of a Tally invoice that is linked to no PO / quotation / enquiry, to see what the work was: new roll, or jobwork and which of the 7 kinds.
// The invoice PDF is found by its number written in an attachment of a mail (data/audit-invoice-to-mail-2026-11-11.json). The AI reads only the item lines and must quote them as evidence; a vague answer writes nothing.
// MODE: (default) dry run = counts only. SAMPLE=40 = read 40 and print the answers, WRITE NOTHING. APPLY=1 [LIMIT=n] = read and write. Undo: data/undo-invoice-work-2026-11-11.json. Stop the app first.
// @ts-nocheck
import fs from "fs";
for (const l of fs.readFileSync("C:/AshokaRolls/app/.env.local", "utf8").split(String.fromCharCode(10))) { const m = l.trim().match(/^([A-Z0-9_]+)=(.*)$/); if (m && !process.env[m[1]]) process.env[m[1]] = m[2].replace(/^"|"$/g, ""); }
import { getDb } from "../src/lib/db";
const KINDS = ["Recoating", "Grinding", "Repair", "Recoating + Grinding", "Recoating + Repair", "Grinding + Repair", "Recoating + Grinding + Repair"];
const norm = (s: string) => String(s ?? "").toLowerCase().replace(/[^a-z0-9]/g, "");
(async () => {
  const db = await getDb(); const q = async (s: string, p: any[] = []) => (await db.query(s, p)).rows;
  const audit = new Map<number, string[]>(); for (const r of JSON.parse(fs.readFileSync("C:/AshokaRolls/data/audit-invoice-to-mail-2026-11-11.json", "utf8"))) audit.set(r.id, r.mails.map((m) => m.k));
  // invoices on a billing row with nothing else linked, whose work is not yet known
  const inv = await q(`SELECT i.id, i.invoice_no, i.enquiry_id, e.enquiry_type t, e.jobwork_types jt, e.work_known wk FROM invoices i JOIN enquiries e ON e.id=i.enquiry_id
    WHERE i.tally_guid IS NOT NULL AND e.source IN ('Tally','Invoice (Credflow)')
      AND NOT EXISTS (SELECT 1 FROM quotes x WHERE x.enquiry_id=e.id AND NOT x.is_test) AND NOT EXISTS (SELECT 1 FROM purchase_orders x WHERE x.enquiry_id=e.id) AND NOT EXISTS (SELECT 1 FROM proforma_invoices x WHERE x.enquiry_id=e.id)
      AND (e.work_known = false OR (e.enquiry_type='jobwork' AND COALESCE(e.jobwork_types,'')=''))`);
  const cand: any[] = [];
  for (const i of inv) {
    const keys = audit.get(i.id) ?? []; if (!keys.length) continue;
    const atts = await q(`SELECT a.filename, a.saved_path, a.size, a.text_content FROM email_attachments a WHERE a.email_key = ANY($1::text[]) AND a.saved_path IS NOT NULL AND a.filename ~* '[.]pdf$' AND COALESCE(a.size,0) < 7000000`, [keys]);
    const k = norm(i.invoice_no);
    const hit = atts.find((a) => norm(a.text_content).includes(k) && /(tax invoice|invoice)/i.test((a.text_content ?? "").slice(0, 1500) + a.filename));
    if (hit) cand.push({ ...i, file: hit.saved_path, name: hit.filename });
  }
  console.log(`Tally invoices on a billing row with no PO / quotation / PI / enquiry and the work not yet known: ${inv.length}; of those with the actual invoice PDF in a mail: ${cand.length}`);
  if (process.env.DUMP === "1") { fs.writeFileSync("C:/AshokaRolls/data/invoice-work-candidates-2026-11-11.json", JSON.stringify(cand)); console.log("candidates written:", cand.length); process.exit(0); }
  const sample = parseInt(process.env.SAMPLE ?? "0", 10), apply = process.env.APPLY === "1", limit = parseInt(process.env.LIMIT ?? "100000", 10);
  if (!sample && !apply) { console.log("DRY RUN - nothing read"); process.exit(0); }
  const key = process.env.ANTHROPIC_API_KEY; if (!key) { console.log("no AI key"); process.exit(1); }
  const model = process.env.ANTHROPIC_MODEL || "claude-sonnet-5-5";
  const work = (sample ? cand.slice(0, sample) : cand.slice(0, limit)); const undo: any[] = []; let jw = 0, nr = 0, none = 0;
  for (const c of work) {
    let out: any = null;
    try {
      const r = await fetch("https://api.anthropic.com/v1/messages", { method: "POST", headers: { "x-api-key": key, "anthropic-version": "2023-06-01", "content-type": "application/json" }, signal: AbortSignal.timeout(100000),
        body: JSON.stringify({ model, max_tokens: 600, messages: [{ role: "user", content: [
          { type: "document", source: { type: "base64", media_type: "application/pdf", data: fs.readFileSync(c.file).toString("base64") } },
          { type: "text", text: `This is a GST tax invoice issued by Ashoka Rolls LLP (it makes NEW industrial rollers and does JOBWORK on a customer's own rolls). Read ONLY the invoice's item lines (description of goods / services); ignore the letterhead, our company description, bank details and terms. ` +
            `Reply with ONE JSON object: {"work":"new_roll"|"jobwork"|null,"jobwork_kind":null,"evidence":""}. "work" = "jobwork" if the items are recoating / re-covering / grinding / repair / journal or shaft work on the customer's roll (job work, sent by challan); "new_roll" if the items are new rollers or goods supplied. "jobwork_kind" only for jobwork and only when the item lines name the job: exactly one of ${KINDS.join(" | ")} (journal or shaft change counts as Repair). "evidence" = the item description copied word for word from the invoice. If the items do not say, use null and an empty evidence. Do not infer from our letterhead.` }] }] }) });
      if (r.ok) { const j = await r.json(); const t = (j.content ?? []).map((x) => x.text ?? "").join(""); out = JSON.parse(t.slice(t.indexOf("{"), t.lastIndexOf("}") + 1)); }
    } catch { /* skip */ }
    const w = out && (out.work === "jobwork" || out.work === "new_roll") && String(out.evidence ?? "").length > 8 ? out : null;
    if (sample) { console.log(c.invoice_no, "|", c.name.slice(0, 30), "->", JSON.stringify(out)?.slice(0, 260)); }
    if (!w) { none++; continue; }
    if (w.work === "new_roll") nr++; else jw++;
    if (apply) {
      const kind = KINDS.includes(w.jobwork_kind) ? w.jobwork_kind : null;
      undo.push({ enq: c.enquiry_id, type: c.t, jt: c.jt, wk: c.wk });
      await db.query("UPDATE enquiries SET enquiry_type=$2, work_known=true, jobwork_types=CASE WHEN $2='jobwork' THEN COALESCE($3, jobwork_types) ELSE NULL END WHERE id=$1", [c.enquiry_id, w.work, kind]);
      await db.query("INSERT INTO activity (enquiry_id, action, detail) VALUES ($1,'Work read from the tax invoice',$2)", [c.enquiry_id, `${w.work}${kind ? " / " + kind : ""}: ${String(w.evidence).slice(0, 120)}`]);
    }
  }
  console.log(`read ${work.length}: jobwork ${jw}, new roll ${nr}, the invoice items do not say ${none}`);
  if (apply) fs.writeFileSync("C:/AshokaRolls/data/undo-invoice-work-2026-11-11.json", JSON.stringify(undo));
  process.exit(0);
})();
