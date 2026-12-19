// Removes the signature logos / banner images that the file attach (backfill-enquiry-files-2026-11-09.ts) added by mistake. Only documents that script added (data/undo-backfill-files-2026-11-09*.json) can be removed.
// A file is a signature image when its name says logo/signature/banner/social-icon, or when the very same image sits on 4+ different mails (a footer picture). Dry run by default; APPLY=1 writes. Undo: data/undo-remove-logos-2026-11-09.json (the removed rows).
// @ts-nocheck
import fs from "fs";
import { getDb } from "../src/lib/db";
(async () => {
  const db = await getDb();
  const ids: number[] = [];
  for (const f of fs.readdirSync("C:/AshokaRolls/data").filter((x) => /^undo-backfill-files-2026-11-09.*\.json$/.test(x))) ids.push(...JSON.parse(fs.readFileSync("C:/AshokaRolls/data/" + f, "utf8")));
  const rows = (await db.query(`
    SELECT d.id, d.enquiry_id, d.kind, d.name, d.url, d.gmail_msg_id, d.client_id
    FROM documents d JOIN email_attachments a ON a.email_key = d.gmail_msg_id AND a.filename = d.name
    WHERE d.id = ANY($1::int[]) AND d.name ~* '\\.(jpe?g|png|gif|tiff?)$'
      AND ( d.name ~* '(logo|signature|banner|footer|facebook|linkedin|twitter|instagram|youtube)'
            OR a.sha1 IN (SELECT sha1 FROM email_attachments WHERE sha1 IS NOT NULL AND filename ~* '\\.(jpe?g|png|gif)$' GROUP BY sha1 HAVING count(DISTINCT email_key) >= 4) )`, [ids])).rows;
  const byName: Record<string, number> = {}; for (const r of rows) byName[r.name] = (byName[r.name] ?? 0) + 1;
  console.log(`to remove: ${rows.length} documents on ${new Set(rows.map((r) => r.enquiry_id)).size} enquiries (of ${ids.length} added by the attach)`);
  console.log("names:", JSON.stringify(Object.entries(byName).sort((a, b) => b[1] - a[1]).slice(0, 15)));
  if (process.env.APPLY !== "1") { console.log("DRY RUN - nothing written"); process.exit(0); }
  fs.writeFileSync("C:/AshokaRolls/data/undo-remove-logos-2026-11-09.json", JSON.stringify(rows));
  await db.query("DELETE FROM documents WHERE id = ANY($1::int[])", [rows.map((r) => r.id)]);
  console.log("removed", rows.length);
  process.exit(0);
})();
