// Puts the place on the two Star Paper companies so they can never be mixed up again. Undo: set city/state back to NULL on #1373 and #343.
// @ts-nocheck
import { getDb } from "../src/lib/db";
(async () => {
  const db = await getDb();
  await db.query("UPDATE clients SET city='Saharanpur', state='Uttar Pradesh' WHERE id=1373 AND city IS NULL");
  await db.query("UPDATE clients SET city='Dubai', state='UAE' WHERE id=343 AND city IS NULL");
  console.log((await db.query("SELECT id,name,city,state,in_tally,market_type,(SELECT count(*) FROM enquiries WHERE client_id=clients.id)::int enq FROM clients WHERE id IN (1373,343,284)")).rows);
  process.exit(0);
})();
