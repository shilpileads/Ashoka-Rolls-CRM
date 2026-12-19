// UNDO of a mistake: for about 20 minutes the app put the person's OWN labels (0 Procurement, 0 Others, 0 Exhibitions) on mails by itself.
// This removes those labels again ONLY from mails where both are true: the app's record says it applied the label after the run started, AND Gmail's own history says the label was added after that point.
// Labels the person put on mails earlier are never in that set. Run without --apply to see the numbers. Stop the app first (the database allows one process).
// @ts-nocheck
import { getDb } from "../src/lib/db";
import { modifyToken } from "../src/lib/gmail";

const START = "2026-11-07 15:29:20+05:30"; // when the merged rule went live
const OWN = ["0 Procurement", "0 Others", "0 Exhibitions"];
(async () => {
  const apply = process.argv.includes("--apply");
  const db = await getDb();
  const token = await modifyToken();
  const h = { authorization: `Bearer ${token}`, "content-type": "application/json" };
  const A = "https://gmail.googleapis.com/gmail/v1/users/me";
  const labels = (await (await fetch(`${A}/labels`, { headers: h })).json()).labels;
  const id = Object.fromEntries(OWN.map((n) => [n, labels.find((l) => l.name === n)?.id]));
  const idName = Object.fromEntries(Object.entries(id).map(([n, i]) => [i, n]));

  // 1. what the app's own record says it applied since START
  const rows = (await db.query(`SELECT thread_hex, applied FROM mail_label_state2 WHERE at >= $1::timestamptz`, [START])).rows;
  const dbSet = new Map(); // "thread|label"
  for (const r of rows) for (const n of OWN) if ((r.applied ?? []).includes(n)) dbSet.set(`${r.thread_hex}|${n}`, true);

  // 2. Gmail's history since just before START: the newest thread the app touched before START gives the starting point
  const before = (await db.query(`SELECT thread_hex FROM mail_label_state2 WHERE at < $1::timestamptz ORDER BY at DESC LIMIT 1`, [START])).rows[0]?.thread_hex;
  const t0 = await (await fetch(`${A}/threads/${before}?format=minimal`, { headers: h })).json();
  const startId = t0.messages.map((m) => BigInt(m.historyId)).reduce((a, b) => (a > b ? a : b)).toString();
  const added = new Set();
  let page = "";
  do {
    const r = await (await fetch(`${A}/history?startHistoryId=${startId}&historyTypes=labelAdded&maxResults=500${page ? "&pageToken=" + page : ""}`, { headers: h })).json();
    for (const hh of r.history ?? []) for (const e of hh.labelsAdded ?? []) for (const lid of e.labelIds ?? []) if (idName[lid]) added.add(`${e.message.threadId}|${idName[lid]}`);
    page = r.nextPageToken ?? "";
  } while (page);

  const both = [...dbSet.keys()].filter((k) => added.has(k));
  const per = Object.fromEntries(OWN.map((n) => [n, both.filter((k) => k.endsWith("|" + n)).length]));
  console.log("app says applied since start:", dbSet.size, "| Gmail history says added since start:", added.size, "| in both (will be removed):", both.length, per);
  if (apply) {
    let done = 0;
    for (const k of both) {
      const [t, n] = k.split("|");
      const r = await fetch(`${A}/threads/${t}/modify`, { method: "POST", headers: h, body: JSON.stringify({ removeLabelIds: [id[n]] }) });
      if (r.ok) done++;
    }
    console.log("removed:", done);
  }
  process.exit(0);
})();
