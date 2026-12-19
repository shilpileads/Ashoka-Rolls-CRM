import { getDb } from "../src/lib/db";
(async () => {
  const db = await getDb();
  const INFO_ENQ = `SELECT e.id FROM enquiries e WHERE e.duplicate_of IS NULL AND EXISTS (SELECT 1 FROM emails m WHERE m.enquiry_id=e.id AND m.mailbox='info') AND NOT EXISTS (SELECT 1 FROM emails m WHERE m.enquiry_id=e.id AND COALESCE(m.mailbox,'marketing')<>'info')`;
  const po = (await db.query(`SELECT left(m.subject,60) s, left(m.from_addr,32) frm, left(m.to_addr,30) tto, m.direction d, left(regexp_replace(m.body_text,'\s+',' ','g'),110) b, c.name co
     FROM emails m LEFT JOIN clients c ON c.id=m.client_id WHERE m.mailbox='info' AND m.classification='po' AND m.enquiry_id IN (${INFO_ENQ}) ORDER BY random() LIMIT 12`)).rows;
  console.log("== PO samples"); for (const r of po as any[]) console.log(`- [${r.d}] ${r.frm} -> ${r.tto} | ${r.s} | ${r.co} | ${r.b}`);
  const en = (await db.query(`SELECT left(m.subject,60) s, left(m.from_addr,32) frm, left(regexp_replace(m.body_text,'\s+',' ','g'),110) b, c.name co
     FROM enquiries e JOIN clients c ON c.id=e.client_id JOIN LATERAL (SELECT * FROM emails x WHERE x.enquiry_id=e.id ORDER BY x.sent_at LIMIT 1) m ON true
     WHERE e.id IN (${INFO_ENQ}) ORDER BY random() LIMIT 12`)).rows;
  console.log("== enquiry samples"); for (const r of en as any[]) console.log(`- ${r.frm} | ${r.s} | ${r.co} | ${r.b}`);
  console.log("== counts"); console.table((await db.query(`SELECT m.classification c, m.direction d, count(*)::int n FROM emails m WHERE m.mailbox='info' AND m.enquiry_id IN (${INFO_ENQ}) GROUP BY 1,2 ORDER BY 3 DESC`)).rows);
  process.exit(0);
})();
