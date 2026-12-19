import { getDb } from "../src/lib/db";
import { readRollsInto } from "../src/lib/rollRead";
(async () => {
  const db = await getDb();
  const id = parseInt(process.argv[2], 10);
  const m = (await db.query<{ subject: string; body_text: string }>(`SELECT subject, body_text FROM emails WHERE enquiry_id=$1 AND direction='in' AND body_text IS NOT NULL ORDER BY sent_at LIMIT 1`, [id])).rows[0];
  console.log("mail:", m?.subject?.slice(0, 60));
  console.log("added:", m ? await readRollsInto(id, m.subject, m.body_text) : 0);
  console.table((await db.query(`SELECT line_no, roll_type, qty, dia::float8 dia, fl::float8 fl, drawing_no, field_status FROM enquiry_rolls WHERE enquiry_id=$1 ORDER BY line_no`, [id])).rows);
  console.table((await db.query(`SELECT kind, name FROM roll_options`)).rows);
  process.exit(0);
})();
