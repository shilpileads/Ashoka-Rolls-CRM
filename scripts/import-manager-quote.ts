// Records a quotation that was given to the sales manager (on WhatsApp) but never mailed to the client.
//   npx tsx scripts/import-manager-quote.ts "<pdf>" <enquiryId> <YYYY-MM-DD handed> <managerName>
import fs from "node:fs";
import path from "node:path";
import { getDb } from "../src/lib/db";
import { extractText } from "../src/lib/ingest/extract";

(async () => {
  const [pdf, eidRaw, handed, mgrName] = process.argv.slice(2);
  const eid = parseInt(eidRaw, 10);
  const db = await getDb();
  const buf = fs.readFileSync(pdf);
  const name = path.basename(pdf);
  const text = (await extractText(name, "application/pdf", buf)).replace(/\r/g, "");

  const quoteNo = /ARLLP\/[A-Z0-9]+\/\d{4}-\d{2}\/M\d+/.exec(text)?.[0];
  const dm = /(\d{2})\.(\d{2})\.(\d{4})/.exec(text.slice(text.indexOf(quoteNo ?? "ARLLP")));
  if (!quoteNo || !dm) throw new Error("Could not read the quotation number / date");
  const qdate = `${dm[3]}-${dm[2]}-${dm[1]}`;

  // line items: "N. description ... <qty> <price>/- Each"
  const body = text.slice(text.indexOf("Price in Rs.") + 12, text.search(/Total \(before GST\)|Term & Conditions/));
  const blocks = body.split(/\n(?=\d{1,2}\.\s)/).map((b) => b.replace(/-- \d of \d --[\s\S]*?Price in Rs\./g, "").trim()).filter((b) => /^\d{1,2}\./.test(b));
  const items = blocks.map((b) => {
    const m = /(\d{1,3})\s+([\d,]+)\/-\s*Each/.exec(b);
    const desc = b.replace(/^\d{1,2}\.\s*/, "").replace(/(\d{1,3})\s+([\d,]+)\/-\s*Each[\s\S]*$/, "").replace(/\s+/g, " ").trim();
    return { desc, qty: m ? parseInt(m[1], 10) : 1, price: m ? parseInt(m[2].replace(/,/g, ""), 10) : 0 };
  });
  const subtotal = items.reduce((s, i) => s + i.qty * i.price, 0);
  const stated = /Total \(before GST\)\s+\d+\s+([\d,]+)/.exec(text)?.[1]?.replace(/,/g, "");
  console.log(`${quoteNo} dated ${qdate}: ${items.length} lines, ${items.reduce((s, i) => s + i.qty, 0)} rolls, total ${subtotal}${stated ? ` (PDF says ${stated}${Number(stated) === subtotal ? ", matches" : ", DIFFERENT"})` : ""}`);
  const term = (k: string) => new RegExp(`${k}\\s*:\\s*([^\\n]+)`).exec(text)?.[1]?.trim() ?? null;

  const exist = await db.query("SELECT 1 FROM quotes WHERE quote_no=$1 AND quote_date=$2::date", [quoteNo, qdate]);
  if (exist.rows.length) { console.log("already in the app, nothing changed"); process.exit(0); }
  const mgr = (await db.query<{ id: number }>("SELECT id FROM app_users WHERE name=$1", [mgrName])).rows[0]?.id ?? null;

  const dir = path.resolve(process.cwd(), "..", "data", "attachments", "manager");
  fs.mkdirSync(dir, { recursive: true });
  const saved = path.join(dir, name);
  fs.copyFileSync(pdf, saved);

  const rev = (await db.query<{ r: number | null }>("SELECT max(revision) r FROM quotes WHERE quote_no=$1", [quoteNo])).rows[0].r;
  const q = (await db.query<{ id: number }>(
    `INSERT INTO quotes (quote_no, enquiry_id, revision, quote_date, status, subtotal, gst_pct, validity, delivery, rate_terms, payment_terms, handed_at, handed_to, handed_via, pdf_url)
     VALUES ($1,$2,$3,$4::date,'with_manager',$5,18,$6,$7,$8,$9,$10::timestamptz,$11,'whatsapp',$12) RETURNING id`,
    [quoteNo, eid, rev === null || rev === undefined ? 0 : rev + 1, qdate, subtotal, term("Validity"), term("Delivery"), term("Rate"), term("Payment"), `${handed}T14:38:00+05:30`, mgr, saved])).rows[0].id;
  let n = 1;
  for (const it of items) await db.query("INSERT INTO quote_lines (quote_id, line_no, description, qty, unit_price) VALUES ($1,$2,$3,$4,$5)", [q, n++, it.desc.slice(0, 700), it.qty, it.price]);
  await db.query("INSERT INTO documents (enquiry_id, client_id, kind, name, url) SELECT id, client_id, 'quote', $2, $3 FROM enquiries WHERE id=$1", [eid, name, "file:///" + saved.replace(/\\/g, "/")]);
  await db.query("UPDATE enquiries SET with_mgr=true, status='open', stage=CASE WHEN stage='enquiry' THEN 'quoted' ELSE stage END, sales_manager_id=COALESCE(sales_manager_id,$2) WHERE id=$1", [eid, mgr]);
  await db.query("INSERT INTO activity (enquiry_id, action, detail) VALUES ($1,'Quotation given to the sales manager (WhatsApp), not yet sent to the client',$2)", [eid, quoteNo]);
  console.log("saved as quotation id", q, "on enquiry", eid, "- stage: with manager");
  process.exit(0);
})().catch((e) => { console.error(String(e.message ?? e)); process.exit(1); });
