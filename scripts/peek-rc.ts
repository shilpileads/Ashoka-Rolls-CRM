import { getDb } from "../src/lib/db";
(async () => {
  const db = await getDb();
  console.table((await db.query(`SELECT column_name FROM information_schema.columns WHERE table_name='rate_card' ORDER BY ordinal_position`)).rows.map((r: any) => r.column_name).join(", "));
  console.table((await db.query(`SELECT * FROM rate_card LIMIT 6`)).rows);
  console.table((await db.query(`SELECT count(*) n FROM rate_card`)).rows);
  process.exit(0);
})();
