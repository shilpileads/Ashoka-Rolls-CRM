// Khatema Fibres Ltd: a quotation the sales manager sent to the client on WhatsApp (no email, no enquiry mail on file).
//   npx tsx scripts/add-khatema.ts "<pdf>"
import fs from "node:fs";
import path from "node:path";
import { getDb } from "../src/lib/db";

(async () => {
  const pdf = process.argv[2];
  const db = await getDb();
  const name = path.basename(pdf);
  const QUOTE_NO = "ARLLP/SSPMPL/2026-27/M070", QDATE = "2026-10-08";
  // read from the PDF: 10 lines, one roll each (no quantity column), prices as printed
  const lines: { kind: "Felt Roll" | "Press Roll"; work: string; dia: number; fl: number; price: number; coating: string | null }[] = [
    { kind: "Felt Roll", work: "Recoating", dia: 245, fl: 2800, price: 11834, coating: "Ebonite" },
    { kind: "Felt Roll", work: "Recoating", dia: 270, fl: 2665, price: 12412, coating: "Ebonite" },
    { kind: "Felt Roll", work: "Recoating", dia: 235, fl: 2665, price: 10803, coating: "Ebonite" },
    { kind: "Felt Roll", work: "Recoating", dia: 290, fl: 3890, price: 19459, coating: "Ebonite" },
    { kind: "Felt Roll", work: "Recoating", dia: 270, fl: 4270, price: 19887, coating: "Ebonite" },
    { kind: "Press Roll", work: "Grinding", dia: 485, fl: 4200, price: 14055, coating: null },
    { kind: "Press Roll", work: "Grinding", dia: 510, fl: 3820, price: 13442, coating: null },
    { kind: "Felt Roll", work: "Recoating", dia: 310, fl: 4025, price: 21523, coating: "Ebonite" },
    { kind: "Felt Roll", work: "Recoating", dia: 260, fl: 4225, price: 18949, coating: "Ebonite" },
    { kind: "Press Roll", work: "Recoating", dia: 880, fl: 2725, price: 330924, coating: "Ash Tech" },
  ];
  const total = lines.reduce((s, l) => s + l.price, 0);
  if (total !== 473288) throw new Error(`Total ${total} does not match the 4,73,288 the lines should add to`);

  if ((await db.query("SELECT 1 FROM quotes WHERE quote_no=$1 AND quote_date=$2::date", [QUOTE_NO, QDATE])).rows.length) { console.log("already recorded"); process.exit(0); }
  const mgr = (await db.query<{ id: number }>("SELECT id FROM app_users WHERE name='P R Sinha'")).rows[0].id;

  // company: a new lead, only if it is not already there
  let cid = (await db.query<{ id: number }>("SELECT id FROM clients WHERE lower(name) LIKE 'khatema fibres%' LIMIT 1")).rows[0]?.id;
  if (!cid) cid = (await db.query<{ id: number }>("INSERT INTO clients (name, customer_type, market_type, name_ok) VALUES ('Khatema Fibres Ltd.','New Prospect','Domestic',true) RETURNING id")).rows[0].id;
  await db.query("INSERT INTO contacts (client_id, name, designation, is_primary) SELECT $1,'Shivakant Mishra','Concerned person (WhatsApp, via Sinha Ji)',true WHERE NOT EXISTS (SELECT 1 FROM contacts WHERE client_id=$1 AND name='Shivakant Mishra')", [cid]);

  // enquiry: dated by the quotation, marked "no enquiry on file"
  const cnt = (await db.query<{ n: number }>("SELECT count(*)::int n FROM enquiries WHERE ref LIKE 'JW-26-27/%'")).rows[0].n;
  const cnt2 = (await db.query<{ n: number }>("SELECT count(*)::int n FROM enquiries WHERE enquiry_no LIKE 'AR/ENQ/2026-27/%'")).rows[0].n;
  const e = (await db.query<{ id: number }>(
    `INSERT INTO enquiries (enquiry_no, ref, client_id, enquiry_date, received_at, source, enquiry_type, jobwork_types, subject, stage, status, sales_manager_id, no_enquiry_on_file, remarks)
     VALUES ($1,$2,$3,$4::date,$4::date,'Quotation given by the sales manager (WhatsApp)','jobwork','Recoating + Grinding','Re-coating and grinding of rollers (10 rolls)','quoted','open',$5,true,$6) RETURNING id`,
    [`AR/ENQ/2026-27/${String(cnt2 + 1).padStart(4, "0")}`, `JW-26-27/${String(cnt + 1).padStart(4, "0")}`, cid, QDATE, mgr,
     "Prices raised 15% as per Mohit's instructions. Sinha Ji sent it to Mr Shivakant Mishra on WhatsApp; no email."])).rows[0].id;

  let ln = 0;
  for (const l of lines) {
    ln++;
    await db.query("INSERT INTO enquiry_rolls (enquiry_id, line_no, roll_type, coating, qty, dia, fl) VALUES ($1,$2,$3,$4,1,$5,$6)", [e, ln, l.kind, l.coating, l.dia, l.fl]);
  }

  const dir = path.resolve(process.cwd(), "..", "data", "attachments", "manager");
  fs.mkdirSync(dir, { recursive: true });
  const saved = path.join(dir, name);
  fs.copyFileSync(pdf, saved);
  const q = (await db.query<{ id: number }>(
    `INSERT INTO quotes (quote_no, enquiry_id, revision, quote_date, status, subtotal, gst_pct, validity, delivery, rate_terms, payment_terms, sent_at, sent_via, handed_at, handed_to, handed_via, pdf_url)
     VALUES ($1,$2,COALESCE((SELECT max(revision)+1 FROM quotes WHERE quote_no=$1),0),$3::date,'sent',$4,18,'15 Days','2-3 Weeks','Ex- Our Works, Ghaziabad and Taxes, Packing & Freight Extra.','50% advance & Balance against P.I.',
             '2026-10-08T17:13:00+05:30','manager_whatsapp','2026-10-08T17:13:00+05:30',$5,'whatsapp',$6) RETURNING id`,
    [QUOTE_NO, e, QDATE, total, mgr, saved])).rows[0].id;
  ln = 0;
  for (const l of lines) {
    ln++;
    await db.query("INSERT INTO quote_lines (quote_id, line_no, description, qty, unit_price) VALUES ($1,$2,$3,1,$4)",
      [q, ln, `${l.work} of ${l.kind}${l.coating ? ` with ${l.coating} coating` : ""} — complete to size Dia ${l.dia} x ${l.fl} mm FL`, l.price]);
  }
  await db.query("INSERT INTO documents (enquiry_id, client_id, kind, name, url) VALUES ($1,$2,'quote',$3,$4)", [e, cid, name, "file:///" + saved.replace(/\\/g, "/")]);
  await db.query("INSERT INTO activity (enquiry_id, action, detail) VALUES ($1,'Quotation sent to the client by the sales manager on WhatsApp (not by email)',$2)", [e, QUOTE_NO]);
  console.log(`Khatema Fibres Ltd. (client ${cid}) enquiry ${e}, quotation ${q}: ${lines.length} rolls, total ${total}`);
  process.exit(0);
})().catch((e) => { console.error(String(e.message ?? e)); process.exit(1); });
