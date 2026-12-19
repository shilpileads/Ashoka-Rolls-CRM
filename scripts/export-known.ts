// Writes the message ids (and a normalised subject + time) of every mail the app already holds, so a big file can be counted without the database.
import fs from "node:fs";
import path from "node:path";
import { getDb } from "../src/lib/db";
(async () => {
  const db = await getDb();
  const rows = (await db.query<{ mid: string | null; subj: string | null; t: string; frm: string | null }>(
    `SELECT message_id AS mid, lower(regexp_replace(COALESCE(subject,''), '^((re|fwd?|fw)[: ]+)+', '', 'i')) AS subj, extract(epoch from sent_at)::bigint::text AS t, lower(from_addr) AS frm FROM emails`)).rows;
  const out = path.resolve(process.cwd(), "..", "data", "known-mail.json");
  fs.writeFileSync(out, JSON.stringify(rows.map((r) => [(r.mid ?? "").toLowerCase().replace(/[<>]/g, ""), r.subj ?? "", Number(r.t), r.frm ?? ""])));
  console.log("exported", rows.length, "known mails to", out);
  process.exit(0);
})();
