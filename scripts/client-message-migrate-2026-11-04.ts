// The desk kept the client's pasted message in "remarks"; it now has its own field (client_message). Move it for the enquiries the desk made.
// @ts-nocheck
import { getDb } from "../src/lib/db";
(async () => {
  const db = await getDb();
  const r = await db.query("UPDATE enquiries SET client_message=remarks, remarks=NULL WHERE client_message IS NULL AND remarks IS NOT NULL AND remarks<>'' AND id IN (SELECT enquiry_id FROM desk_links WHERE enquiry_id IS NOT NULL)");
  console.log("moved:", r.affectedRows);
  process.exit(0);
})();
