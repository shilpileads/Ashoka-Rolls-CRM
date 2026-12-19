// Records quotations that were SENT by us (an ashokarolls.com mail carrying our own offer PDF, recognised by its content: our letterhead + "ARLLP/.../Q-nnn/yy-yy" number) but are not on the enquiry's quotation list.
// This is what the "0 Quotation" Gmail label does; here it runs on mails that live in other mailboxes (Manoj, Mohit, info, sales), which can never be labelled in marketing's Gmail.
// Only FY 2026-27 (mails since 1 Apr 2026). Dry run by default (lists them); APPLY=1 records them. Undo: data/undo-sent-quotes-2026-11-15.json (the quote ids added). Stop the app first.
// @ts-nocheck
import fs from "fs";
import { getDb } from "../src/lib/db";
(async () => {
  const db = await getDb(); const q = async (s: string, p: any[] = []) => (await db.query(s, p)).rows;
  const MONTHS = ["january", "february", "march", "april", "may", "june", "july", "august", "september", "october", "november", "december"];
  const rows = await q(`SELECT a.filename, a.saved_path, a.text_content, m.gmail_msg_id, m.enquiry_id, m.sent_at::text sent_at, c.name client, e.stage, e.status
    FROM email_attachments a JOIN emails m ON m.gmail_msg_id=a.email_key
    JOIN enquiries e ON e.id=m.enquiry_id AND e.duplicate_of IS NULL JOIN clients c ON c.id=e.client_id
    WHERE a.filename ~* '\\.pdf$' AND a.saved_path IS NOT NULL AND m.direction='out' AND m.from_addr ILIKE '%@ashokarolls.com%' AND m.sent_at >= '2026-04-01'
      AND a.text_content ~* 'ARLLP/[A-Za-z0-9]+/(Q-[0-9]+|[0-9]{4}-[0-9]{2})' ORDER BY m.sent_at`);
  const out: any[] = [];
  for (const r of rows) {
    const t = String(r.text_content ?? "").replace(/\s+/g, " ");
    const qno = (t.match(/ARLLP\/[A-Z]\/Q-\d+\/\d{2}-\d{2}/i)?.[0] ?? t.match(/ARLLP\/[A-Za-z0-9]+\/\d{4}-\d{2}\/\s?[A-Za-z]*\d+/i)?.[0] ?? null)?.replace(/\s+/g, "") ?? null;
    const ours = /ashoka\s+rolls/i.test(t) && (/\b(offer|quotation)\b/i.test(t) || !!qno) && !/purchase\s+order|proforma\s+invoice/i.test(t.slice(0, 600));
    if (!ours || !qno) continue;
    const dm = t.match(/(\d{1,2})\s+([A-Za-z]+),?\s+(20\d{2})/); const mi = dm ? MONTHS.indexOf(dm[2].toLowerCase()) : -1;
    const dn = t.match(/\b(\d{1,2})[.\/-](\d{1,2})[.\/-](20\d{2})\b/);
    const qdate = dm && mi >= 0 ? `${dm[3]}-${String(mi + 1).padStart(2, "0")}-${dm[1].padStart(2, "0")}` : dn && +dn[2] >= 1 && +dn[2] <= 12 ? `${dn[3]}-${dn[2].padStart(2, "0")}-${dn[1].padStart(2, "0")}` : r.sent_at.slice(0, 10);
    const usd = /\$\s?[\d,]+(?:\.\d+)?/.test(t);
    const tot = ([...t.matchAll(/\$\s?([\d,]+\.\d{2})/g)].map((x) => x[1]).sort((a, b) => parseFloat(b.replace(/,/g, "")) - parseFloat(a.replace(/,/g, "")))[0]) ?? null;
    const rupee = [...t.matchAll(/\b(\d{1,3})\s+([\d,]{4,})\s*\/-\s*Each/gi)].reduce((s, x) => s + parseInt(x[1], 10) * parseInt(x[2].replace(/,/g, ""), 10), 0);
    const have = await q("SELECT id, enquiry_id FROM quotes WHERE (pdf_url=$1 OR lower(quote_no)=lower($2)) AND NOT is_test LIMIT 1", [r.saved_path, qno]);
    if (have.length) continue;                                                       // already on the list (this or another enquiry)
    if (out.some((o) => o.qno.toLowerCase() === qno.toLowerCase())) continue;        // the same PDF sent twice
    out.push({ ...r, qno, qdate, usd, tot, rupee });
  }
  console.log("sent quotations missing from the list:", out.length);
  for (const o of out) console.log(" ", o.enquiry_id, "|", o.client, "|", o.qno, "|", o.qdate, "|", o.usd ? "$" + o.tot : "Rs " + (o.rupee || "?"), "| stage", o.stage, "|", o.filename.slice(0, 40));
  if (process.env.APPLY === "1") {
    const ids: number[] = [];
    await db.transaction(async (tx) => {
      for (const o of out) {
        const rev = (await tx.query("SELECT COALESCE(max(revision)+1,0)::int AS n FROM quotes WHERE lower(quote_no)=lower($1)", [o.qno])).rows[0].n;
        const ins = await tx.query(`INSERT INTO quotes (quote_no, enquiry_id, revision, quote_date, status, pdf_url, sent_at, sent_via, own_pdf, subtotal, internal_notes)
          VALUES ($1,$2,$3,$4::date,'sent',$5,$6::timestamptz,'email',true,$7,$8) RETURNING id`,
          [o.qno, o.enquiry_id, rev, o.qdate, o.saved_path, `${o.qdate}T12:00:00+05:30`, o.usd ? 0 : o.rupee || parseFloat((o.tot ?? "0").replace(/,/g, "")), o.usd && o.tot ? `Offer in US dollars: $${o.tot}. Recorded from the offer PDF in our sent mail.` : "Recorded from the offer PDF in our sent mail."]);
        ids.push(ins.rows[0].id);
        await tx.query("UPDATE enquiries SET stage=CASE WHEN stage IN ('enquiry') THEN 'quoted' ELSE stage END WHERE id=$1", [o.enquiry_id]);
        await tx.query("INSERT INTO activity (enquiry_id, action, detail) VALUES ($1,'Quotation recorded from the offer PDF (found in our sent mail)',$2)", [o.enquiry_id, o.qno + (o.usd && o.tot ? " · $" + o.tot : "")]);
      }
    });
    fs.writeFileSync("C:/AshokaRolls/data/undo-sent-quotes-2026-11-15.json", JSON.stringify(ids));
    console.log("DONE: recorded", ids.length);
  }
  process.exit(0);
})();
