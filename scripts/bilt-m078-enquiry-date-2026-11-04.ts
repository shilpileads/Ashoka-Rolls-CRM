// BILT / Ballarpur M078 (enquiry 5710) was made and sent on 2 Nov: the enquiry is a November enquiry. Its date was 30 Oct (when the drawing photo came on WhatsApp).
// @ts-nocheck
import { getDb } from "../src/lib/db";
import fs from "node:fs";
(async () => {
  const db = await getDb();
  const e = (await db.query<any>("SELECT id, enquiry_date::text d, received_at::text r FROM enquiries WHERE id=5710")).rows[0];
  if (e.d === "2026-11-02") { console.log("already 2 Nov"); process.exit(0); }
  await db.query("UPDATE enquiries SET enquiry_date='2026-11-02', received_at='2026-11-02' WHERE id=5710");
  await db.query("INSERT INTO activity (enquiry_id, action, detail) VALUES (5710,'Enquiry date set to the day it was quoted',$1)", [`was ${e.d} (drawing photo on WhatsApp); quotation M078 made and sent 02.11.2026`]);
  fs.writeFileSync("../data/bilt-m078-date-undo-2026-11-04.json", JSON.stringify(e));
  console.log("5710:", e.d, "->", "2026-11-02");
  process.exit(0);
})();
