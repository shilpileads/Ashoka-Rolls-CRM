import { getDb } from "../src/lib/db";
(async () => {
  const db = await getDb();
  console.table((await db.query(`SELECT mailbox, source_file, count(*) n, min(sent_at)::date::text first, max(sent_at)::date::text last FROM emails GROUP BY 1,2 ORDER BY 1,2`)).rows);
  console.table((await db.query(`SELECT count(*) total, count(DISTINCT message_id) distinct_msgid FROM emails WHERE message_id IS NOT NULL`)).rows);
  console.table((await db.query(`
    SELECT count(*) AS subject_groups, sum(n) AS mails FROM (
      SELECT lower(regexp_replace(subject, '^((re|fwd?|fw)[: ]+)+', '', 'i')) s, count(*) n, count(DISTINCT mailbox) boxes
      FROM emails WHERE subject IS NOT NULL AND length(subject) > 12 GROUP BY 1 HAVING count(DISTINCT mailbox) > 1) x`)).rows);
  process.exit(0);
})();
