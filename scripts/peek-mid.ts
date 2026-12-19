import { getDb } from "../src/lib/db";
(async () => { const db = await getDb(); const r = await db.query(`SELECT gmail_msg_id FROM emails WHERE subject ILIKE 'INQ#10918803%' ORDER BY sent_at LIMIT 1`); console.log(encodeURIComponent((r.rows[0] as any).gmail_msg_id)); process.exit(0); })();
