// Links each existing enquiry to the people on its mails: its main contact, and any company contact whose address appears
// on a mail (from / to / cc) already attached to that enquiry. Safe to re-run.  npx tsx scripts/link-enquiry-contacts.ts
import { getDb } from "../src/lib/db";
(async () => {
  const db = await getDb();
  await db.query(`CREATE TABLE IF NOT EXISTS enquiry_contacts (
    enquiry_id int NOT NULL REFERENCES enquiries(id) ON DELETE CASCADE,
    contact_id int NOT NULL REFERENCES contacts(id) ON DELETE CASCADE,
    role text NOT NULL DEFAULT 'cc', PRIMARY KEY (enquiry_id, contact_id))`);
  const a = await db.query(
    `INSERT INTO enquiry_contacts (enquiry_id, contact_id, role)
     SELECT id, contact_id, 'sender' FROM enquiries WHERE contact_id IS NOT NULL
     ON CONFLICT DO NOTHING`);
  const b = await db.query(
    `INSERT INTO enquiry_contacts (enquiry_id, contact_id, role)
     SELECT DISTINCT e.id, ct.id, 'cc'
     FROM enquiries e
     JOIN contacts ct ON ct.client_id = e.client_id AND COALESCE(ct.email,'') <> ''
     JOIN emails m ON m.enquiry_id = e.id
                  AND lower(concat_ws(',', m.from_addr, m.to_addr, m.cc_addr)) LIKE '%' || lower(ct.email) || '%'
     WHERE ct.email !~* '(credflow|ashokaroll|amdllp|mailer-daemon|noreply|no-reply)'
     ON CONFLICT DO NOTHING`);
  const n = (await db.query<{ n: number }>("SELECT count(*)::int AS n FROM enquiry_contacts")).rows[0].n;
  console.log(`linked: ${a.affectedRows ?? "?"} main + ${b.affectedRows ?? "?"} from mails; ${n} links in total`);
  process.exit(0);
})();
