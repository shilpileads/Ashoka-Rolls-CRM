// Finds open, never-quoted, never-answered email enquiries whose FIRST mail is a sales pitch / promotion / vendor offer (not a customer asking Ashoka for roll work), using the same AI judge as the inbox.
// Dry run by default (prints the list); APPLY=1 bins them (restorable from the Bin). Undo list: data/undo-pitch-2026-11-15.json. Stop the app first.
// @ts-nocheck
import fs from "fs";
for (const l of fs.readFileSync("C:/AshokaRolls/app/.env.local", "utf8").split(String.fromCharCode(10))) { const m = l.trim().match(/^([A-Z0-9_]+)=(.*)$/); if (m && !process.env[m[1]]) process.env[m[1]] = m[2].trim().replace(/^["']|["']$/g, ""); }
import { getDb } from "../src/lib/db";
import { judgeItems } from "../src/lib/mailJudge";
(async () => {
  const db = await getDb(); const q = async (s: string, p: any[] = []) => (await db.query(s, p)).rows;
  const rows = await q(`SELECT e.id, c.name client, left(e.subject,60) subj, f.from_name, f.from_addr, f.subject msubj, left(f.body_text,1100) body,
      (SELECT string_agg(a.filename, ', ') FROM email_attachments a WHERE a.email_key=f.gmail_msg_id) atts
    FROM enquiries e JOIN clients c ON c.id=e.client_id
    JOIN LATERAL (SELECT m.* FROM emails m WHERE m.enquiry_id=e.id AND m.direction='in' ORDER BY m.sent_at LIMIT 1) f ON true
    WHERE e.duplicate_of IS NULL AND e.status='open' AND e.stage='enquiry' AND e.source LIKE 'Email%'
      AND NOT EXISTS (SELECT 1 FROM quotes x WHERE x.enquiry_id=e.id AND NOT x.is_test)
      AND NOT EXISTS (SELECT 1 FROM emails o WHERE o.enquiry_id=e.id AND o.direction='out')
      AND NOT EXISTS (SELECT 1 FROM invoices i WHERE i.enquiry_id=e.id)
      AND NOT EXISTS (SELECT 1 FROM purchase_orders p WHERE p.enquiry_id=e.id)
      AND NOT EXISTS (SELECT 1 FROM emails m WHERE m.enquiry_id=e.id AND m.direction='in' AND m.sent_at > f.sent_at + interval '1 hour')
    ORDER BY e.id`);
  console.log("candidates:", rows.length);
  const bin: any[] = [];
  for (let i = 0; i < rows.length; i += 10) {
    const chunk = rows.slice(i, i + 10);
    let out = [];
    try { out = await judgeItems(chunk.map((r) => ({ id: String(r.id), from: `${r.from_name ?? ""} <${r.from_addr ?? ""}>`, subject: r.msubj ?? r.subj ?? "", attachments: r.atts ?? "", body: (r.body ?? "").replace(/\s+/g, " ") }))); } catch (e) { console.log("chunk failed:", String(e).slice(0, 100)); continue; }
    for (const o of out) { const r = chunk.find((x) => String(x.id) === String(o.id)); const why = String(o.why ?? "");
      const pitch = /(pitch|newsletter|promotion|marketing|exhibition|stall|stand|vendor selling|selling|offering|logistics|freight|forwarder|internal|compliance|msme|software|erp|brochure|thank you|certificate|travel|auction|for sale|used machinery|introduction|credential|renewal|supplier evaluation|vendor registration|bank|cheque|tickets|ledger|robot|sales pitch)/i.test(why);
      const realAsk = /(not rolls|does not make|doesn't make|not a roll|printing|bearing|rfq|quotation required|requests? (a |an )?(quot|price|offer)|asking ashoka to quote|enquiry from customer|inquiry|vendor sending quotation|vendor quoting|vendor sending proforma|ashoka is being quoted)/i.test(why) && !/(newsletter|exhibition|thank you|logistics|freight|forwarder|software|erp)/i.test(why);
      if (r && o.enquiry === false && o.customer !== true && pitch && !realAsk) bin.push({ ...r, why }); }
    if ((i / 10) % 10 === 0) console.log("judged", Math.min(i + 10, rows.length), "of", rows.length);
  }
  console.log("NOT a customer enquiry:", bin.length, "of", rows.length);
  const by: Record<string, any[]> = {}; for (const r of bin) (by[r.client] ||= []).push(r);
  for (const [k, v] of Object.entries(by)) console.log(" ", v.length, "|", k, "|", v[0].from_addr, "|", (v[0].msubj ?? v[0].subj ?? "").slice(0, 50), "|", v[0].why);
  if (process.env.APPLY === "1") {
    fs.writeFileSync("C:/AshokaRolls/data/undo-pitch-2026-11-15.json", JSON.stringify(bin.map((r) => r.id)));
    await db.transaction(async (tx) => { for (const r of bin) { await tx.query("UPDATE enquiries SET duplicate_of=id, binned_at=now() WHERE id=$1", [r.id]); await tx.query("INSERT INTO activity (enquiry_id, action, detail) VALUES ($1,'Binned: not an enquiry','Sales pitch / promotion / vendor offer made into an enquiry by the import')", [r.id]); } });
    console.log("DONE: binned", bin.length);
  }
  process.exit(0);
})();
