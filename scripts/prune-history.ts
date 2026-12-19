import { getDb } from "../src/lib/db";
(async () => {
  const db = await getDb();
  const BASE = `FROM emails m WHERE m.inbox_status='history'`;
  const total = (await db.query<{ n: number }>(`SELECT count(*)::int n ${BASE}`)).rows[0].n;
  console.log("waiting in the info@ review list:", total);
  // keep: a known company, or an attachment, or a clearly commercial subject. Everything else is promotional and goes away.
  const KEEP = `(m.client_id IS NOT NULL
      OR EXISTS (SELECT 1 FROM email_attachments a WHERE a.email_key=m.gmail_msg_id)
      OR COALESCE(m.subject,'') ~* '(enquir|inquir|rfq|request for (a )?quot|quotation|purchase order|proforma|\mpo\M|invoice|drawing)')`;
  const drop = (await db.query<{ n: number }>(`SELECT count(*)::int n ${BASE} AND NOT ${KEEP}`)).rows[0].n;
  await db.query(`UPDATE emails m SET inbox_status='dismissed' WHERE m.inbox_status='history' AND NOT ${KEEP}`);
  console.log("removed as promotional (no company, no attachment, no commercial subject):", drop);
  const left = (await db.query<{ cls: string; n: number }>(`SELECT classification cls, count(*)::int n ${BASE} GROUP BY 1 ORDER BY 2 DESC`)).rows;
  console.table(left);
  console.table((await db.query(`SELECT to_char(sent_at,'YYYY') y, count(*)::int n ${BASE} GROUP BY 1 ORDER BY 1 DESC`)).rows);
  process.exit(0);
})();
