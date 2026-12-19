import { getDb } from "../src/lib/db";
(async () => {
  const db = await getDb();
  const q = async (s: string, p: unknown[] = []) => (await db.query<any>(s, p)).rows;
  console.log("client 25:", await q("SELECT id,name,in_tally,tally_match FROM clients WHERE id=25"));
  console.log("contacts:", (await q("SELECT count(*)::int n FROM contacts WHERE client_id=25"))[0].n,
    "emails:", (await q("SELECT count(*)::int n FROM emails WHERE client_id=25"))[0].n,
    "enquiries:", (await q("SELECT count(*)::int n FROM enquiries WHERE client_id=25"))[0].n);
  console.log(await q(`SELECT split_part(lower(email),'@',2) dom, count(*)::int n FROM contacts WHERE client_id=25 GROUP BY 1 ORDER BY 2 DESC LIMIT 25`));
  console.log(await q(`SELECT matched_by, count(*)::int n FROM emails WHERE client_id=25 GROUP BY 1 ORDER BY 2 DESC`));
  console.log(await q(`SELECT enquiry_no, subject FROM enquiries WHERE client_id=25 ORDER BY id LIMIT 8`));
  console.log("googlemail contacts per tally client:", await q(`SELECT c.id,c.name,count(*)::int n FROM contacts ct JOIN clients c ON c.id=ct.client_id WHERE lower(ct.email) LIKE '%@googlemail.com' AND c.in_tally GROUP BY 1,2 ORDER BY 3 DESC LIMIT 6`));
  process.exit(0);
})();
