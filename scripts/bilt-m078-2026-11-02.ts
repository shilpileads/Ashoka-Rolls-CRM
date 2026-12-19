// Records BILT's new Dryer Felt Guide Roll for SPM-5 (drawing 46-SP5-13570-1-26): enquiry, quotation M078 (made outside the app, given to P.R. Sinha, already mailed to BILT from marketing@ on 02.11.2026).
// The mail was auto-filed on enquiry 5677 (the press top rollers), which is wrong: it moves to the new enquiry.
import { getDb } from "../src/lib/db";
import fs from "node:fs";
import path from "node:path";
(async () => {
  const db = await getDb();
  const q = async (sql: string, p: unknown[] = []) => (await db.query<any>(sql, p)).rows;
  const NO = "ARLLP/SSPMPL/2026-27/M078", CLIENT = 475;
  if ((await q("SELECT 1 FROM quotes WHERE quote_no=$1", [NO])).length) { console.log("already recorded"); process.exit(0); }
  const pdf = path.resolve(process.cwd(), "..", "data", "attachments", "manager", "Ballarpur Industries Ltd - Quotation for New Dryer Felt Guide Roll For SPM-5 - ARLLP-SSPMPL-2026-27-M078.pdf");
  if (!fs.existsSync(pdf)) { console.log("pdf missing", pdf); process.exit(1); }
  const mails = await q("SELECT gmail_msg_id, sent_at::text s, to_addr, message_id, enquiry_id FROM emails WHERE direction='out' AND mailbox='marketing' AND sent_at > '2026-11-02' AND subject ILIKE '%Dryer Felt Guide Roll For SPM-5%' ORDER BY sent_at");
  const real = mails.filter((m: any) => m.to_addr && m.to_addr.includes("biltpaper"));
  if (!real.length) { console.log("sent mail not found"); process.exit(1); }
  const sentMail = real[real.length - 1];
  const undo: any = { mails: mails.map((m: any) => ({ id: m.gmail_msg_id, enquiry_id: m.enquiry_id })) };
  await db.query("BEGIN");
  try {
    const c = (await q("SELECT COALESCE(max(substring(ref from '[0-9]+$')::int),0)::int n FROM enquiries WHERE ref LIKE 'NR-26-27/%'"))[0].n;
    const c2 = (await q("SELECT COALESCE(max(substring(enquiry_no from '[0-9]+$')::int),0)::int n FROM enquiries WHERE enquiry_no LIKE 'AR/ENQ/2026-27/%'"))[0].n;
    const ref = `NR-26-27/${String(c + 1).padStart(4, "0")}`, no = `AR/ENQ/2026-27/${String(c2 + 1).padStart(4, "0")}`;
    const mech = (await q("SELECT id FROM contacts WHERE client_id=$1 AND lower(email)='mechanicalpaper@biltpaper.in' LIMIT 1", [CLIENT]))[0]?.id;
    const purch = (await q("SELECT id FROM contacts WHERE client_id=$1 AND lower(email)='purchase@biltpaper.in' LIMIT 1", [CLIENT]))[0]?.id;
    const e = (await q(`INSERT INTO enquiries (enquiry_no, ref, client_id, contact_id, enquiry_date, received_at, source, enquiry_type, subject, sales_manager_id, stage, status)
        VALUES ($1,$2,$3,$4,'2026-10-30','2026-10-30','WhatsApp','new_roll','New Dryer Felt Guide Roll for SPM-5 (BILT drawing 46-SP5-13570-1-26)',5,'quoted','open') RETURNING id`, [no, ref, CLIENT, mech ?? purch]))[0].id;
    undo.enquiry = e;
    for (const k of [mech, purch].filter(Boolean)) await db.query("INSERT INTO enquiry_contacts (enquiry_id, contact_id, role) VALUES ($1,$2,'to') ON CONFLICT DO NOTHING", [e, k]);
    const roll = (await q(`INSERT INTO enquiry_rolls (enquiry_id, line_no, roll_type, qty, dia, fl, oal, shell_od, shell_thk, id_mm, bearing_no, drawing_no, our_coating, coating_thickness, shell_material, other_spec)
        VALUES ($1,1,'Dryer Felt Guide Roll For SPM-5',1,286,2930,3190,273,15,243,'22313K','46-SP5-13570-1-26','Ash Nite','8','M.S. seamless pipe SA106 Gr.A, 273 OD x Sch 80','Bearing centres 3130. Cast iron hubs dia 246 x 300, EN-19 journals dia 100 x 420. Dynamic balance at 400 RPM. Drawing rubber 6.5 mm; quoted 8 mm. Rate does not include bearing and bearing housing (SKF 22313K + H2313, plummer block SN 613).') RETURNING id`, [e]))[0].id;
    const desc = "New Dryer Felt Guide Roll For SPM-5\nComplete to Size : Dia 286mm X 2930mm FL.\nBearing no. : 22313K\nDrawing No. : 46-SP5-13570-1-26\nPipe Size : OD 273mm, ID 243mm\nShell Thickness. : 15mm.\nCoating : Ash Nite\nCoating Thickness. : 8mm.\nNote: Above rate does not include Bearing and Bearing Housing.";
    const qid = (await q(`INSERT INTO quotes (quote_no, enquiry_id, revision, quote_date, status, subtotal, gst_pct, validity, delivery, rate_terms, payment_terms, gst_terms, pdf_url, own_pdf,
          sent_at, sent_to, sent_via, emailed_at, sent_message_id, handed_at, handed_to, handed_via, sales_name, sales_phone, bill_to_name, bill_to_place, internal_notes)
        VALUES ($1,$2,0,'2026-11-02','sent',102000,18,'15 Days','At earliest','Ex- Our Works, Ghaziabad and Taxes, Packing & Freight Extra.','50% advance & balance against P.I.','18% Extra',$3,true,
          $4::timestamptz,$5,'email',$4::timestamptz,$6,'2026-11-02 12:00:00+05',5,'whatsapp','P.R. Sinha','+91-8851561043','Ballarpur Industries Limited','Shree Gopal, Yamuna Nagar 135001',
          'Made outside the app on 02.11.2026, given to P.R. Sinha, mailed to BILT from marketing@ at 12:50 (an empty first mail went at 12:48). Drawing says rubber 6.5 mm, quote says 8 mm (Ash Nite). Rate excludes bearing and bearing housing. Hand-over time and MD approval not recorded.') RETURNING id`,
        [NO, e, pdf, sentMail.s, sentMail.to_addr, sentMail.message_id]))[0].id;
    undo.quote = qid;
    await db.query("INSERT INTO quote_lines (quote_id, line_no, roll_id, description, qty, unit_price) VALUES ($1,1,$2,$3,1,102000)", [qid, roll, desc]);
    await db.query("UPDATE emails SET enquiry_id=$2, client_id=$3, inbox_status='handled' WHERE gmail_msg_id = ANY($1::text[])", [mails.map((m: any) => m.gmail_msg_id), e, CLIENT]);
    await db.query("UPDATE documents SET enquiry_id=$2 WHERE gmail_msg_id = ANY($1::text[])", [mails.map((m: any) => m.gmail_msg_id), e]);
    await db.query(`INSERT INTO documents (enquiry_id, client_id, kind, name, url, gmail_msg_id)
       SELECT $1, $2, a.kind, a.filename, 'file:///' || replace(a.saved_path, '\', '/'), a.email_key FROM email_attachments a
       WHERE a.email_key = ANY($3::text[]) AND a.saved_path IS NOT NULL AND a.filename ~* '\.(pdf|jpe?g)$' AND NOT EXISTS (SELECT 1 FROM documents d WHERE d.gmail_msg_id=a.email_key AND d.name=a.filename)`, [e, CLIENT, mails.map((m: any) => m.gmail_msg_id)]);
    await db.query("INSERT INTO activity (enquiry_id, action, detail) VALUES ($1,'Enquiry recorded (drawing 46-SP5-13570-1-26 from BILT)',$2),($1,'Quotation recorded (made outside the app) and mailed to the client',$3)", [e, "Dryer felt guide roll for SPM-5, Dia 286 x 2930; drawing photo came on WhatsApp on 30.10.2026", `${NO} · ₹1,02,000 · given to P R Sinha · mailed from marketing@ to ${sentMail.to_addr} on 02.11.2026`]);
    await db.query("COMMIT");
    fs.writeFileSync("../data/bilt-m078-undo-2026-11-02.json", JSON.stringify(undo));
    console.log("recorded: enquiry", e, ref, "quote", qid, "roll", roll, "| mails moved off 5677:", mails.length);
  } catch (err) { await db.query("ROLLBACK"); console.log("FAILED", String((err as Error).message)); }
  process.exit(0);
})();
