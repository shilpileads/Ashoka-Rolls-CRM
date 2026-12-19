// Records BILT Ballarpur's two press top rollers: the client's request (forwarded by Best Engg Works), the enquiry, and quotation M077 made outside the app, given to P.R. Sinha, NOT yet mailed to the client.
import { getDb } from "../src/lib/db";
import fs from "node:fs";
(async () => {
  const db = await getDb();
  const q = async (sql: string, p: unknown[] = []) => (await db.query<any>(sql, p)).rows;
  const NO = "ARLLP/SSPMPL/2026-27/M077", CLIENT = 475;
  if ((await q("SELECT 1 FROM quotes WHERE quote_no=$1", [NO])).length) { console.log("already recorded"); process.exit(0); }
  const fwd = (await q("SELECT gmail_msg_id, enquiry_id, client_id FROM emails WHERE lower(from_addr)='bestgears1967@gmail.com' AND sent_at > '2026-10-30' AND subject ILIKE '%NEED OFFER%' ORDER BY sent_at DESC LIMIT 1"))[0];
  if (!fwd) { console.log("forwarded mail not found"); process.exit(1); }
  const pdf = "C:\AshokaRolls\data\attachments\manager\BILT Ballarpur Industries - Quotation for Re-Coating of Press Top Rollers - 30.10.2026.pdf";
  const undo: any = { mail: { id: fwd.gmail_msg_id, enquiry_id: fwd.enquiry_id, client_id: fwd.client_id } };
  await db.query("BEGIN");
  try {
    let cid = (await q("SELECT id FROM contacts WHERE client_id=$1 AND lower(email)='rajesh.sharma@biltpaper.in' LIMIT 1", [CLIENT]))[0]?.id;
    undo.contacts = [];
    if (!cid) { cid = (await q("INSERT INTO contacts (client_id, name, email, is_primary) VALUES ($1,'Rajesh Kumar Sharma','rajesh.sharma@biltpaper.in',false) RETURNING id", [CLIENT]))[0].id; undo.contacts.push(cid); }
    const mech = (await q("SELECT id FROM contacts WHERE client_id=$1 AND lower(email)='mechanicalpaper@biltpaper.in' LIMIT 1", [CLIENT]))[0]?.id;
    const c = (await q("SELECT COALESCE(max(substring(ref from '[0-9]+$')::int),0)::int n FROM enquiries WHERE ref LIKE 'JW-26-27/%'"))[0].n;
    const c2 = (await q("SELECT COALESCE(max(substring(enquiry_no from '[0-9]+$')::int),0)::int n FROM enquiries WHERE enquiry_no LIKE 'AR/ENQ/2026-27/%'"))[0].n;
    const ref = `JW-26-27/${String(c + 1).padStart(4, "0")}`, no = `AR/ENQ/2026-27/${String(c2 + 1).padStart(4, "0")}`;
    const e = (await q(`INSERT INTO enquiries (enquiry_no, ref, client_id, contact_id, enquiry_date, received_at, source, enquiry_type, jobwork_types, subject, sales_manager_id, stage, status)
        VALUES ($1,$2,$3,$4,'2026-10-29','2026-10-29','Email - marketing@','jobwork','Recoating','Re-coating of PM-5 size press top roll and 2nd press top roll (BILT, via Best Engg Works)',5,'quoted','open') RETURNING id`, [no, ref, CLIENT, mech ?? cid]))[0].id;
    undo.enquiry = e;
    for (const k of [mech, cid].filter(Boolean)) await db.query("INSERT INTO enquiry_contacts (enquiry_id, contact_id, role) VALUES ($1,$2,'sender') ON CONFLICT DO NOTHING", [e, k]);
    const rolls = [
      ["PM-5 Size Press Top Roll", 450, 2430, "Ash Rock", "15", "0-1 P&J. Crowning dia 4 thou. Client wrote: Microrock, thk 15 mm."],
      ["2nd Press Top Roll", 500, 2550, "Ash Rock", "15", "0-1 P&J. Client wrote: Microrock, thk 15 mm."],
    ] as const;
    const rollIds: number[] = [];
    for (let i = 0; i < rolls.length; i++) {
      const r = rolls[i];
      rollIds.push((await q("INSERT INTO enquiry_rolls (enquiry_id, line_no, roll_type, qty, dia, fl, our_coating, coating, coating_thickness, other_spec) VALUES ($1,$2,$3,1,$4,$5,$6,'Microrock',$7,$8) RETURNING id", [e, i + 1, r[0], r[1], r[2], r[3], r[4], r[5]]))[0].id);
    }
    const prices = [87500, 102000], total = 189500;
    const qid = (await q(`INSERT INTO quotes (quote_no, enquiry_id, revision, quote_date, status, subtotal, gst_pct, validity, delivery, rate_terms, payment_terms, gst_terms, pdf_url,
          handed_at, handed_to, handed_via, sent_via, sales_name, sales_phone, bill_to_name, bill_to_place, internal_notes)
        VALUES ($1,$2,0,'2026-10-30','with_manager',$3,18,'15 Days','At earliest','Ex- Our Works, Ghaziabad and Taxes, Packing & Freight Extra.','100% against P.I.','18% Extra',$4,
          '2026-10-30 12:00:00+05',5,'whatsapp','manager_whatsapp','P.R. Sinha','+91-8851561043','BILT - Ballarpur Industries Ltd.','Yamunanagar (Haryana)',
          'Made outside the app, given to P.R. Sinha. NOT yet mailed to the client: to be mailed from the app as a reply on the forwarded "NEED OFFER" mail, addressed to BILT (mechanicalpaper@biltpaper.in, cc Rajesh Kumar Sharma), not to the forwarder Best Engg Works. Hand-over time and the MD approval are not recorded. Rate includes dynamic balancing.') RETURNING id`, [NO, e, total, pdf]))[0].id;
    undo.quote = qid;
    const desc = [
      "Re-Coating of PM-5 Size Press Top Roller With Ash Rock Coating\nComplete to Size : Dia 450 X 2430 mm FL.\nCoating : 15 mm thick, 0-1 P&J\nCrowning Dia : 4 Thou",
      "Re-Coating of 2nd Press Top Roller With Ash Rock Coating\nComplete to Size : Dia 500 X 2550 mm FL.\nCoating : 15 mm thick, 0-1 P&J",
    ];
    for (let i = 0; i < 2; i++) await db.query("INSERT INTO quote_lines (quote_id, line_no, roll_id, description, qty, unit_price) VALUES ($1,$2,$3,$4,1,$5)", [qid, i + 1, rollIds[i], desc[i], prices[i]]);
    // the client's request (forwarded) belongs to this enquiry, not to the unrelated one it had been filed on
    await db.query("UPDATE emails SET enquiry_id=$2, client_id=$3, inbox_status='handled' WHERE gmail_msg_id=$1", [fwd.gmail_msg_id, e, CLIENT]);
    await db.query("INSERT INTO activity (enquiry_id, action, detail) VALUES ($1,'Enquiry recorded from the forwarded mail',$2),($1,'Quotation recorded (made outside the app)',$3)", [e, "BILT (mechanicalpaper@biltpaper.in) asked on 29.10.2026; the mail reached us forwarded by Best Engg Works on 30.10.2026", `${NO} · ₹1,89,500 for 2 rolls · given to P R Sinha, not yet mailed to the client`]);
    await db.query("COMMIT");
    fs.writeFileSync("../data/bilt-m077-undo-2026-10-30.json", JSON.stringify(undo));
    console.log("recorded: enquiry", e, ref, "quote", qid, "rolls", rollIds.join(","), "| forwarded mail moved from enquiry", fwd.enquiry_id, "to", e);
  } catch (err) { await db.query("ROLLBACK"); console.log("FAILED", String((err as Error).message)); }
  process.exit(0);
})();
