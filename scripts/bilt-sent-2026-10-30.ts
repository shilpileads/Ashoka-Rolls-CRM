// The BILT quotation M077 was mailed from marketing@ in Gmail (as a reply on the forwarded "NEED OFFER" mail): record it as sent to the client.
import { getDb } from "../src/lib/db";
(async () => {
  const db = await getDb();
  const q = async (sql: string, p: unknown[] = []) => (await db.query<any>(sql, p)).rows;
  const m = (await q("SELECT gmail_msg_id, sent_at::text s, to_addr, message_id FROM emails WHERE direction='out' AND enquiry_id=5677 AND subject='Re: NEED OFFER' ORDER BY sent_at DESC LIMIT 1"))[0];
  if (!m) { console.log("mail not found"); process.exit(1); }
  const link = `https://mail.google.com/mail/?authuser=marketing@ashokarolls.com#search/${encodeURIComponent("rfc822msgid:" + String(m.message_id).replace(/^<|>$/g, ""))}`;
  await db.query("BEGIN");
  try {
    await db.query("UPDATE quotes SET status='sent', sent_at=$2::timestamptz, emailed_at=$2::timestamptz, sent_to=$3, sent_via='email', sent_message_id=$4, email_link=$5, internal_notes=COALESCE(internal_notes,'') || ' Mailed to the client from marketing@ in Gmail on 30.10.2026 (reply on the forwarded NEED OFFER mail), not from the app.' WHERE id=$1", [1816, m.s, m.to_addr, m.message_id, link]);
    await db.query("UPDATE enquiries SET stage=CASE WHEN stage IN ('enquiry','quoted','revised') THEN 'quoted' ELSE stage END, with_mgr=false WHERE id=5677");
    await db.query("UPDATE emails SET inbox_status='handled' WHERE gmail_msg_id=$1", [m.gmail_msg_id]);
    for (const em of String(m.to_addr).split(/[,;\s]+/).filter((x: string) => x.includes("@"))) {
      const c = (await q("SELECT id FROM contacts WHERE client_id=475 AND lower(email)=lower($1) LIMIT 1", [em]))[0];
      if (c) await db.query("INSERT INTO enquiry_contacts (enquiry_id, contact_id, role) VALUES (5677,$1,'to') ON CONFLICT DO NOTHING", [c.id]);
    }
    await db.query("INSERT INTO activity (enquiry_id, action, detail) VALUES (5677,'Quotation mailed to the client (from Gmail, outside the app)',$1)", [`ARLLP/SSPMPL/2026-27/M077 → ${m.to_addr} on 30.10.2026`]);
    await db.query("COMMIT");
    console.log(JSON.stringify(await q("SELECT quote_no, status, sent_at::text, sent_to, sent_via FROM quotes WHERE id=1816")));
  } catch (e) { await db.query("ROLLBACK"); console.log("FAILED", String((e as Error).message)); }
  process.exit(0);
})();
