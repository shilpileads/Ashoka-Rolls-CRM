// Records the KM Papers journey made outside the app: enquiry, quotation M076 (4 rolls), P R Sinha, MD approval, and the mails sent to the client on 29.10.2026.
import { getDb } from "../src/lib/db";
import fs from "node:fs";
(async () => {
  const db = await getDb();
  const q = async (sql: string, p: unknown[] = []) => (await db.query<any>(sql, p)).rows;
  const NO = "ARLLP/SSPMPL/2026-27/M076";
  if ((await q("SELECT 1 FROM quotes WHERE quote_no=$1", [NO])).length) { console.log("already recorded"); process.exit(0); }
  const sent = await q(`SELECT gmail_msg_id, sent_at::text s FROM emails WHERE sent_at > '2026-10-29' AND direction='out' AND lower(COALESCE(to_addr,'')) LIKE '%kmpapers%' ORDER BY sent_at`);
  const pdfRow = (await q(`SELECT a.saved_path, a.filename FROM email_attachments a WHERE a.filename ILIKE 'KM Papers - Quotation%' ORDER BY a.id DESC LIMIT 1`))[0];
  if (sent.length !== 3 || !pdfRow) { console.log("unexpected mails/pdf", sent.length, !!pdfRow); process.exit(1); }
  const undo: any = {};
  await db.query("BEGIN");
  try {
    const client = (await q(`INSERT INTO clients (name, customer_type, market_type, name_ok, in_tally, industry, industry_src, address, city, state)
        VALUES ('KM Papers','New Prospect','Domestic',true,false,'Paper','manual','Kichha Road, Kuraiya, Rudrapur, Uttarakhand - 263148','Rudrapur','Uttarakhand') RETURNING id`))[0].id;
    undo.client = client;
    const c1 = (await q("INSERT INTO contacts (client_id, name, designation, email, is_primary) VALUES ($1,'Akshat Middha',NULL,'akshat@kmpapers.com',true) RETURNING id", [client]))[0].id;
    const c2 = (await q("INSERT INTO contacts (client_id, name, email, is_primary) VALUES ($1,'KM Papers','kmpapers1516@gmail.com',false) RETURNING id", [client]))[0].id;
    undo.contacts = [c1, c2];
    const when = "2026-10-29";
    const c = (await q("SELECT COALESCE(max(substring(ref from '[0-9]+$')::int),0)::int n FROM enquiries WHERE ref LIKE 'NR-26-27/%'"))[0].n;
    const c2n = (await q("SELECT COALESCE(max(substring(enquiry_no from '[0-9]+$')::int),0)::int n FROM enquiries WHERE enquiry_no LIKE 'AR/ENQ/2026-27/%'"))[0].n;
    const ref = `NR-26-27/${String(c + 1).padStart(4, "0")}`, no = `AR/ENQ/2026-27/${String(c2n + 1).padStart(4, "0")}`;
    const e = (await q(`INSERT INTO enquiries (enquiry_no, ref, client_id, contact_id, enquiry_date, received_at, source, enquiry_type, subject, sales_manager_id, stage, status)
        VALUES ($1,$2,$3,$4,$5::date,$5::date,'Verbal (told to sales manager)','new_roll','New felt rollers and press rollers (KM Papers)',5,'quoted','open') RETURNING id`, [no, ref, client, c1, when]))[0].id;
    undo.enquiry = e;
    await db.query("INSERT INTO enquiry_contacts (enquiry_id, contact_id, role) VALUES ($1,$2,'sender'),($1,$3,'cc') ON CONFLICT DO NOTHING", [e, c1, c2]);
    const rolls = [
      ["New Felt Roll With Ash Nite Rubber Coating", 375, 4500, "22318K", 4950, 169000, "Ash Nite"],
      ["New Felt Roll With Ash Black Rubber Coating", 375, 4500, "22318K", 4950, 184000, "Ash Black"],
      ["New Press Roll With PU Coating", 1500, 4400, "23296K", 5200, 6300000, "PU Coating"],
      ["New Press Roll (BDR) With Ash Tech Press BD Rubber Coating", 1250, 4400, "23284K", 5200, 3380000, "Ash Tech Press BD"],
    ] as const;
    const rollIds: number[] = [];
    for (let i = 0; i < rolls.length; i++) {
      const r = rolls[i];
      rollIds.push((await q("INSERT INTO enquiry_rolls (enquiry_id, line_no, roll_type, qty, dia, fl, bearing_no, bearing_centre, our_coating) VALUES ($1,$2,$3,1,$4,$5,$6,$7,$8) RETURNING id", [e, i + 1, r[0].replace(/^New /, "").replace(/ With .*$/, ""), r[1], r[2], r[3], r[4], r[6]]))[0].id);
    }
    const total = rolls.reduce((a, r) => a + r[5], 0);
    const pdf = pdfRow.saved_path;
    const qid = (await q(`INSERT INTO quotes (quote_no, enquiry_id, revision, quote_date, status, subtotal, gst_pct, validity, delivery, rate_terms, payment_terms, gst_terms, pdf_url, attn,
          sent_at, sent_to, sent_via, emailed_at, handed_at, handed_to, handed_via, approved_by, approved_at, approval_note, sales_name, sales_phone, bill_to_name, bill_to_place, internal_notes)
        VALUES ($1,$2,0,'2026-10-29','sent',$3,18,'15 Days','At earliest','Ex- Our Works, Ghaziabad and Taxes, Packing & Freight Extra.','50% advance & Balance against P.I.','18% Extra',$4,'Mr. Akshat Middha',
          '2026-10-29 13:57:00+05','akshat@kmpapers.com, kmpapers1516@gmail.com','email','2026-10-29 13:57:00+05','2026-10-29 12:30:00+05',5,'whatsapp',1,'2026-10-29 13:00:00+05','Approved by the MD (outside the app)','P.R. Sinha','+91-8851561043','KM Papers','Rudrapur',
          'Made outside the app, given to P.R. Sinha, approved by the MD, then mailed to the client from marketing@ (three mails 13:53 to 13:57; the PDF is on the last). Hand-over and approval times are approximate: only the day is known.') RETURNING id`, [NO, e, total, pdf]))[0].id;
    undo.quote = qid;
    const descs = rolls.map((r, i) => `${r[0]}\nComplete to Size : Dia ${r[1]} X ${r[2]} mm FL.\nBearing No : ${r[3]}\nBearing center : ${r[4]}mm.`);
    for (let i = 0; i < rolls.length; i++) await db.query("INSERT INTO quote_lines (quote_id, line_no, roll_id, description, qty, unit_price) VALUES ($1,$2,$3,$4,1,$5)", [qid, i + 1, rollIds[i], descs[i], rolls[i][5]]);
    await db.query("UPDATE emails SET enquiry_id=$2, client_id=$3, inbox_status='handled' WHERE gmail_msg_id = ANY($1::text[])", [sent.map((m: any) => m.gmail_msg_id), e, client]);
    await db.query(`INSERT INTO documents (enquiry_id, client_id, kind, name, url, gmail_msg_id)
       SELECT $1, $2, a.kind, a.filename, 'file:///' || replace(a.saved_path, '\', '/'), a.email_key FROM email_attachments a
       WHERE a.email_key = ANY($3::text[]) AND a.filename ~* '\.pdf$' AND NOT EXISTS (SELECT 1 FROM documents d WHERE d.gmail_msg_id=a.email_key AND d.name=a.filename)`, [e, client, sent.map((m: any) => m.gmail_msg_id)]);
    await db.query("INSERT INTO activity (enquiry_id, action, detail) VALUES ($1,'Quotation recorded (made outside the app)',$2),($1,'Approved by the MD, mailed to the client',$3)", [e, `${NO} · ₹${total.toLocaleString("en-IN")} for 4 rolls · given to P R Sinha`, "marketing@ to akshat@kmpapers.com and kmpapers1516@gmail.com on 29.10.2026"]);
    await db.query("COMMIT");
    fs.writeFileSync("../data/km-m076-undo-2026-10-29.json", JSON.stringify(undo));
    console.log("recorded: client", client, "enquiry", e, ref, "quote", qid, "total", total, "rolls", rollIds.join(","));
  } catch (err) { await db.query("ROLLBACK"); console.log("FAILED", String((err as Error).message)); }
  process.exit(0);
})();
