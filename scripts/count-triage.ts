import { getDb } from "../src/lib/db";
(async () => {
  const db = await getDb();
  console.table((await db.query(`SELECT COALESCE(inbox_status,'(none)') st, count(*) n FROM emails WHERE direction='in' AND enquiry_id IS NULL AND sent_at >= '2026-10-01' AND COALESCE(from_addr,'') !~* 'ashokarolls|ashokaroll1|amdllp' GROUP BY 1 ORDER BY 2 DESC`)).rows);
  console.table((await db.query(`SELECT count(*) per_day_avg FROM emails WHERE direction='in' AND sent_at >= now() - interval '7 days' AND COALESCE(from_addr,'') !~* 'ashokarolls|ashokaroll1|amdllp'`)).rows);
  process.exit(0);
})();
