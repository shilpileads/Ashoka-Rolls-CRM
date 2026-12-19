// @ts-nocheck
import { getDb } from "../src/lib/db";
(async () => {
  const db = await getDb(); const q = async (s, p = []) => (await db.query(s, p)).rows;
  console.log("jobcards:", await q("SELECT * FROM jobcards WHERE client_id=113"));
  console.log("inv cols:", (await q("SELECT column_name FROM information_schema.columns WHERE table_name='invoices'")).map(r=>r.column_name).join(","));
  console.log("inv via enquiry:", await q("SELECT i.* FROM invoices i WHERE i.enquiry_id=3900").catch(e=>String(e.message).slice(0,80)));
  console.log("client 620:", await q("SELECT id,name,in_tally FROM clients WHERE id=620"));
  console.log("mails:", await q("SELECT client_id,direction,sent_at::text s,left(from_addr,40) f,left(to_addr,40) t,left(subject,70) sub FROM emails WHERE lower(from_addr||to_addr||subject) ~ 'kailashi?devi|kdpulp|kashipur'"));
  console.log("other tally-ish tables:", (await q("SELECT table_name FROM information_schema.tables WHERE table_schema='public' AND table_name ~* 'tally|ledger|voucher|sales'")).map(r=>r.table_name));
  process.exit(0);
})();
