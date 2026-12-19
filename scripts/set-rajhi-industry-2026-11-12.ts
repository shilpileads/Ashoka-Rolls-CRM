// Sets the industry of Abdullah Abdulaziz Al Rajhi Industrial Factory (they buy rubber compound for ink rollers). Stop the app first.
// @ts-nocheck
import { getDb } from "../src/lib/db";
(async () => {
  const db = await getDb();
  const r = await db.query("UPDATE clients SET industry='Plastics, Rubber & Chemicals', industry_src='manual' WHERE name ILIKE 'Abdullah Abdulaziz Al Rajhi Industrial Factory' RETURNING id, name, industry");
  console.log(JSON.stringify(r.rows));
  process.exit(0);
})();
