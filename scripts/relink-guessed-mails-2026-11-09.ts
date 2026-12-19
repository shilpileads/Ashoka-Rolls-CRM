// Fixes the mails that were linked to an enquiry only by a guess ("...latest_enquiry"), from the audit (data/audit-guessed-links-2026-11-09.json). NOTHING IS GUESSED:
//  confirmed (hard evidence agrees)  -> stays, stamped "evidence:<what>"
//  move (evidence points elsewhere)  -> goes to that enquiry, with the files that came with the mail
//  conflict / no evidence            -> unlinked from the enquiry (the mail stays in the app on its company); the files that came with it leave the enquiry too
//  thread follow-ups of those        -> follow their thread's certain anchor, else unlinked
// All in ONE transaction. Undo: data/undo-relink-guessed-mails-2026-11-09.json. Stop the app first. Dry run unless APPLY=1.
// @ts-nocheck
import fs from "fs";
import { getDb } from "../src/lib/db";
const CERT = (a: string) => `(COALESCE(${a}.matched_by,'') NOT LIKE '%latest_enquiry%' AND COALESCE(${a}.matched_by,'') NOT LIKE 'client_name%' AND COALESCE(${a}.matched_by,'') <> 'thread' AND COALESCE(${a}.matched_by,'') <> 'guess removed')`;
(async () => {
  const db = await getDb();
  const A = JSON.parse(fs.readFileSync("C:/AshokaRolls/data/audit-guessed-links-2026-11-09.json", "utf8"));
  const guessIds: string[] = [...A.confirmed, ...A.move, ...A.conflict, ...A.none].map((x) => x.id);
  const threads = (await db.query("SELECT DISTINCT thread_hex FROM emails WHERE gmail_msg_id = ANY($1::text[]) AND thread_hex IS NOT NULL", [guessIds])).rows.map((r) => r.thread_hex);
  const followers = (await db.query("SELECT gmail_msg_id id, thread_hex, enquiry_id FROM emails WHERE matched_by='thread' AND enquiry_id IS NOT NULL AND thread_hex = ANY($1::text[]) AND gmail_msg_id <> ALL($2::text[])", [threads, guessIds])).rows;
  const touched = [...guessIds, ...followers.map((f) => f.id)];
  const before = { emails: (await db.query("SELECT gmail_msg_id id, enquiry_id, client_id, matched_by FROM emails WHERE gmail_msg_id = ANY($1::text[])", [touched])).rows,
                   docs: (await db.query("SELECT id, enquiry_id FROM documents WHERE gmail_msg_id = ANY($1::text[]) AND enquiry_id IS NOT NULL", [touched])).rows };
  console.log(`guessed ${guessIds.length}: confirmed ${A.confirmed.length}, move ${A.move.length}, conflict ${A.conflict.length}, none ${A.none.length}; thread follow-ups in those threads: ${followers.length}; documents on them: ${before.docs.length}`);
  if (process.env.APPLY !== "1") { console.log("DRY RUN - nothing written"); process.exit(0); }
  fs.writeFileSync("C:/AshokaRolls/data/undo-relink-guessed-mails-2026-11-09.json", JSON.stringify(before));
  await db.query("CREATE TABLE IF NOT EXISTS mail_guess_unlinked (gmail_msg_id text, enquiry_id int, matched_by text, thread_hex text, at timestamptz DEFAULT now())");
  const stats = { confirmed: 0, moved: 0, unlinked: 0, followersMoved: 0, followersUnlinked: 0, docsMoved: 0, docsDetached: 0 };
  await db.transaction(async (tx) => {
    // confirmed
    const byS = new Map<string, string[]>();
    for (const x of A.confirmed) { const k = x.srcs.join("+"); (byS.get(k) ?? byS.set(k, []).get(k)!).push(x.id); }
    for (const [k, ids] of byS) { await tx.query("UPDATE emails SET matched_by=$2 WHERE gmail_msg_id = ANY($1::text[])", [ids, "evidence:" + k]); stats.confirmed += ids.length; }
    // move
    const grp = new Map<string, { to: number; k: string; ids: string[] }>();
    for (const x of A.move) { const key = x.to + "|" + x.srcs.join("+"); (grp.get(key) ?? grp.set(key, { to: x.to, k: x.srcs.join("+"), ids: [] }).get(key)!).ids.push(x.id); }
    for (const { to, k, ids } of grp.values()) {
      await tx.query("INSERT INTO mail_guess_unlinked (gmail_msg_id, enquiry_id, matched_by, thread_hex) SELECT gmail_msg_id, enquiry_id, matched_by, thread_hex FROM emails WHERE gmail_msg_id = ANY($1::text[])", [ids]);
      stats.docsMoved += (await tx.query("UPDATE documents d SET enquiry_id=$2 FROM emails m WHERE m.gmail_msg_id=d.gmail_msg_id AND m.gmail_msg_id = ANY($1::text[]) AND d.enquiry_id = m.enquiry_id AND d.enquiry_id <> $2", [ids, to])).affectedRows ?? 0;
      await tx.query("UPDATE emails SET enquiry_id=$2, client_id=COALESCE((SELECT client_id FROM enquiries WHERE id=$2), client_id), matched_by=$3 WHERE gmail_msg_id = ANY($1::text[])", [ids, to, "evidence:" + k]);
      stats.moved += ids.length;
    }
    // conflict + none: unlink
    const un = [...A.conflict, ...A.none].map((x) => x.id);
    for (let i = 0; i < un.length; i += 500) {
      const ids = un.slice(i, i + 500);
      await tx.query("INSERT INTO mail_guess_unlinked (gmail_msg_id, enquiry_id, matched_by, thread_hex) SELECT gmail_msg_id, enquiry_id, matched_by, thread_hex FROM emails WHERE gmail_msg_id = ANY($1::text[])", [ids]);
      stats.docsDetached += (await tx.query("UPDATE documents d SET enquiry_id=NULL FROM emails m WHERE m.gmail_msg_id=d.gmail_msg_id AND m.gmail_msg_id = ANY($1::text[]) AND d.enquiry_id = m.enquiry_id", [ids])).affectedRows ?? 0;
      await tx.query("UPDATE emails SET enquiry_id=NULL, matched_by='guess removed' WHERE gmail_msg_id = ANY($1::text[])", [ids]);
      stats.unlinked += ids.length;
    }
    // thread follow-ups: they follow a certain anchor of their thread, otherwise they are unlinked
    const anchors = new Map<string, Set<number>>();
    for (const r of (await tx.query(`SELECT thread_hex, enquiry_id FROM emails m WHERE thread_hex = ANY($1::text[]) AND enquiry_id IS NOT NULL AND ${CERT("m")}`, [threads])).rows) (anchors.get(r.thread_hex) ?? anchors.set(r.thread_hex, new Set()).get(r.thread_hex)!).add(r.enquiry_id);
    for (const f of followers) {
      const set = anchors.get(f.thread_hex);
      if (set?.has(f.enquiry_id)) continue; // its thread is certainly this enquiry's: stays
      if (set && set.size === 1) {
        const to = [...set][0];
        await tx.query("UPDATE documents SET enquiry_id=$2 WHERE gmail_msg_id=$1 AND enquiry_id=$3", [f.id, to, f.enquiry_id]);
        await tx.query("UPDATE emails SET enquiry_id=$2, client_id=COALESCE((SELECT client_id FROM enquiries WHERE id=$2), client_id) WHERE gmail_msg_id=$1", [f.id, to]);
        stats.followersMoved++;
      } else {
        await tx.query("UPDATE documents SET enquiry_id=NULL WHERE gmail_msg_id=$1 AND enquiry_id=$2", [f.id, f.enquiry_id]);
        await tx.query("UPDATE emails SET enquiry_id=NULL, matched_by='guess removed' WHERE gmail_msg_id=$1", [f.id]);
        stats.followersUnlinked++;
      }
    }
  });
  console.log("DONE", JSON.stringify(stats));
  console.log("left linked by a guess:", JSON.stringify((await db.query("SELECT count(*)::int n FROM emails WHERE enquiry_id IS NOT NULL AND matched_by LIKE '%latest_enquiry%'")).rows));
  process.exit(0);
})();
