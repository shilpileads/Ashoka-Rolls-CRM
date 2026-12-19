import { getDb } from "../src/lib/db";
(async () => {
  const db = await getDb();
  // the quotation mailed to Sahota on 15 Oct was filed under Shreyans because both carry the running number M070
  await db.query("UPDATE quotes SET enquiry_id=2311 WHERE id=595");
  const m = (await db.query<{ gmail_msg_id: string }>(`SELECT gmail_msg_id FROM emails WHERE subject ILIKE 'Re: Enquiry: SPL/ENQ/2026-27/0318%' AND direction='out'`)).rows;
  for (const r of m) {
    await db.query("UPDATE emails SET enquiry_id=2311, client_id=579 WHERE gmail_msg_id=$1", [r.gmail_msg_id]);
    await db.query("UPDATE documents SET enquiry_id=2311, client_id=579 WHERE gmail_msg_id=$1", [r.gmail_msg_id]);
  }
  await db.query("UPDATE enquiries SET stage='quoted' WHERE id=2311 AND stage='enquiry'");
  await db.query("INSERT INTO activity (enquiry_id, action, detail) VALUES (2311,'Quotation sent to client by email (filed here after correcting a wrong match)','ARLLP/SPL/2026-27/M070')");
  console.table((await db.query(`SELECT q.id, q.quote_no, q.enquiry_id, q.status, q.sent_at::date::text sent, q.subtotal::float8 sub FROM quotes q WHERE q.id=595`)).rows);
  console.table((await db.query(`SELECT id, stage FROM enquiries WHERE id IN (596,2311)`)).rows);
  process.exit(0);
})();
