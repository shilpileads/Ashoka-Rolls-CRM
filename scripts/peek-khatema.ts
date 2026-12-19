import { getDb } from "../src/lib/db";
(async () => {
  const db = await getDb();
  console.table((await db.query(`SELECT id, name, in_tally, hidden FROM clients WHERE name ~* '(khat|fibre|fiber|katema|khatem)' ORDER BY name LIMIT 20`)).rows);
  console.table((await db.query(`SELECT to_char(m.sent_at at time zone 'Asia/Kolkata','DD Mon HH24:MI') t, m.direction d, m.classification c, left(COALESCE(cl.name,'?'),24) co, left(m.subject,55) s, left(m.to_addr,30) tto FROM emails m LEFT JOIN clients cl ON cl.id=m.client_id
     WHERE m.sent_at > '2026-10-01' AND (m.subject ~* '(khat|fibre|fiber)' OR m.body_text ~* '(khatema|khatima)' OR m.from_addr ~* 'khat' OR m.to_addr ~* 'khat') ORDER BY m.sent_at LIMIT 12`)).rows);
  console.table((await db.query(`SELECT to_char(m.sent_at at time zone 'Asia/Kolkata','DD Mon HH24:MI') t, left(COALESCE(cl.name,'?'),24) co, left(m.subject,55) s, left(m.to_addr,30) tto, m.classification c FROM emails m LEFT JOIN clients cl ON cl.id=m.client_id
     WHERE m.direction='out' AND m.classification IN ('quotation','revised_quotation') AND m.sent_at >= '2026-10-07' AND m.sent_at < '2026-10-10' ORDER BY m.sent_at`)).rows);
  process.exit(0);
})();
