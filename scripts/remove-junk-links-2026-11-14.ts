// Takes the junk LINKS (Google Maps links and bare website addresses from e-mail signatures, saved earlier as "Link: ..." documents) off the two KERYAS PAPER enquiries (5578 and 10957), as asked.
// Real file attachments are never touched. Dry run by default; APPLY=1 writes. Undo: data/undo-junk-links-keryas-2026-11-14.json (every removed row). Stop the app first.
// @ts-nocheck
import fs from "fs";
import { getDb } from "../src/lib/db";
(async () => {
  const db = await getDb();
  const rows = (await db.query(`SELECT id, enquiry_id, client_id, kind, name, url, gmail_msg_id FROM documents
    WHERE enquiry_id IN (5578, 10957) AND name LIKE 'Link: %' AND url ~* '^https?://' AND (url ~* 'google\\.[a-z.]+/maps' OR url ~* 'maps\\.app\\.goo\\.gl' OR url ~* 'goo\\.gl/maps' OR url ~* '^https?://[^/?#]+/?$')`)).rows;
  console.log("junk link rows on the two Keryas enquiries:", rows.length, JSON.stringify(rows.map((r) => [r.enquiry_id, r.url.slice(0, 60)])));
  if (process.env.APPLY !== "1") { console.log("DRY RUN - nothing written"); process.exit(0); }
  fs.writeFileSync("C:/AshokaRolls/data/undo-junk-links-keryas-2026-11-14.json", JSON.stringify(rows));
  await db.query("DELETE FROM documents WHERE id = ANY($1::int[])", [rows.map((r) => r.id)]);
  console.log("DONE: removed", rows.length);
  process.exit(0);
})();
