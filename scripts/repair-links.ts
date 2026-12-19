// Puts enquiries / quotations / mails back with the company their own addresses belong to. App STOPPED.
//   npx tsx scripts/repair-links.ts          -> counts and a sample
//   npx tsx scripts/repair-links.ts --apply  -> does it (undo file written first)
import fs from "node:fs";
import { query, run } from "../src/lib/db";
const APPLY = process.argv.includes("--apply");
const FREE = /^(gmail|yahoo|ymail|hotmail|outlook|rediffmail|live|icloud|aol|protonmail)\./i;
const OWN = /(ashokarolls|ashokaroll1|amdllp|ashokapulp)/i;
const SKIP = /(credflow|mailer-daemon|noreply|no-reply)/i;
const SKIP_CLIENTS = new Set([991, 897]);
const addrs = (s: string | null) => (s ?? "").split(/[;,]/).map((a) => (/[\w.+'-]+@[\w.-]+/.exec(a)?.[0] ?? "").toLowerCase()).filter(Boolean);
(async () => {
  const cm = new Map<string, number>(); const dm = new Map<string, number>();
  for (const r of await query<{ e: string; c: number }>("SELECT lower(email) e, client_id c FROM contacts WHERE email IS NOT NULL AND email<>''")) {
    if (SKIP_CLIENTS.has(r.c)) continue;
    if (cm.has(r.e) && cm.get(r.e) !== r.c) cm.set(r.e, -1); else cm.set(r.e, r.c);
    const d = r.e.split("@")[1]; if (d && !FREE.test(d)) dm.set(d, dm.has(d) && dm.get(d) !== r.c ? -1 : r.c);
  }
  const names = new Map((await query<any>("SELECT id, name FROM clients")).map((c: any) => [c.id, c.name as string]));
  const ownCo = [...names].filter(([, n]) => /^ashoka/i.test(n)).map(([id]) => id);
  const junkName = (n: string) => /[:@]|\.(com|in|net|ru|org|eg|de)|bank|^(we|our|for|the|this|please|dear|my|dgm)|\s.*\s.*\s.*\s.*\s.*\s/i.test(n);
  const tok = (n: string) => n.toLowerCase().replace(/[^a-z ]/g, " ").split(/\s+/).find((w) => w.length >= 4 && !/^(paper|pvt|private|limited|industries|mills|board|group|india|company)$/.test(w)) ?? "";
  const sameCo = (a: number, b: number) => { const x = tok(names.get(a) ?? ""), y = tok(names.get(b) ?? ""); return !!x && !!y && (x.startsWith(y.slice(0, 4)) || y.startsWith(x.slice(0, 4))); };
  const okMove = (from: number, to: number) => !junkName(names.get(to) ?? "") && !sameCo(from, to);
  const ownerOf = (a: string) => { const c = cm.get(a); if (c && c > 0) return c; const d = dm.get(a.split("@")[1]); return d && d > 0 ? d : null; };
  const BIZ = "('enquiry','quotation','revised_quotation','po','pi','invoice','revision_request','regret','followup')";

  // 1. whole enquiries filed under a company none of whose people ever wrote or received on them
  const enqs = await query<{ id: number; cid: number }>("SELECT id, client_id cid FROM enquiries WHERE duplicate_of IS NULL AND binned_at IS NULL");
  const mails = await query<any>(`SELECT enquiry_id eid, direction, from_addr, to_addr, cc_addr FROM emails WHERE enquiry_id IS NOT NULL AND classification IN ${BIZ}`);
  const votes = new Map<number, Map<number, number>>();
  for (const m of mails) {
    const ext = (m.direction === "out" ? addrs(m.to_addr).concat(addrs(m.cc_addr)) : addrs(m.from_addr).concat(addrs(m.cc_addr))).filter((a) => !OWN.test(a) && !SKIP.test(a));
    for (const a of ext) { const o = ownerOf(a); if (o) { const v = votes.get(m.eid) ?? votes.set(m.eid, new Map()).get(m.eid)!; v.set(o, (v.get(o) ?? 0) + 1); } }
  }
  const moves: { id: number; from: number; to: number }[] = [];
  for (const e of enqs) {
    const v = votes.get(e.id); if (!v || v.has(e.cid) || v.size !== 1) continue;
    const to = [...v.keys()][0]; if (ownCo.includes(to) || ownCo.includes(e.cid) || !okMove(e.cid, to)) continue;
    moves.push({ id: e.id, from: e.cid, to });
  }
  console.log("enquiries to move to the company their mails belong to:", moves.length);
  for (const m of moves) console.log(`  enq${m.id}: ${names.get(m.from)} -> ${names.get(m.to)}`);

  // 2. single quotations inside an otherwise right enquiry that were sent to another company
  const qs = await query<any>(`SELECT q.id qid, q.enquiry_id eid, e.client_id cid, q.sent_at, a.email_key mid, m.thread_id, m.to_addr, m.cc_addr FROM quotes q JOIN enquiries e ON e.id=q.enquiry_id
     JOIN email_attachments a ON a.saved_path=q.pdf_url JOIN emails m ON m.gmail_msg_id=a.email_key WHERE q.pdf_url IS NOT NULL AND NOT q.is_test AND m.direction='out' AND e.duplicate_of IS NULL`);
  const movedEnq = new Set(moves.map((m) => m.id));
  const qmoves: { qid: number; eid: number; to: number; mid: string; thread: string | null; sent: string }[] = [];
  const seen = new Set<number>();
  for (const q of qs) {
    if (movedEnq.has(q.eid) || seen.has(q.qid)) continue;
    const ext = addrs(q.to_addr).concat(addrs(q.cc_addr)).filter((a) => !OWN.test(a));
    const o = new Set<number>(); for (const a of ext) { const c = ownerOf(a); if (c) o.add(c); }
    if (o.size === 1 && !o.has(q.cid) && !ownCo.includes([...o][0]) && !ownCo.includes(q.cid) && okMove(q.cid, [...o][0])) { seen.add(q.qid); qmoves.push({ qid: q.qid, eid: q.eid, to: [...o][0], mid: q.mid, thread: q.thread_id, sent: q.sent_at }); }
  }
  console.log("single quotations sent to another company than their enquiry:", qmoves.length);
  for (const q of qmoves) console.log(`  quote${q.qid} enq${q.eid}: ${names.get((enqs.find((e) => e.id === q.eid) ?? { cid: 0 }).cid)} -> ${names.get(q.to)}`);
  if (!APPLY) process.exit(0);

  fs.writeFileSync("../data/repair-links-undo-2026-10-24.json", JSON.stringify({ moves, qmoves }));
  for (const m of moves) { await run("UPDATE enquiries SET client_id=$2 WHERE id=$1", [m.id, m.to]); await run("UPDATE emails SET client_id=$2 WHERE enquiry_id=$1", [m.id, m.to]); }
  const qundo: any[] = [];
  for (const q of qmoves) {
    // the owner's enquiry that was open at the time (latest one on or before the send date), else a new one
    let t = (await query<{ id: number }>("SELECT id FROM enquiries WHERE client_id=$1 AND duplicate_of IS NULL AND binned_at IS NULL AND enquiry_date <= $2::date + 3 ORDER BY enquiry_date DESC, id DESC LIMIT 1", [q.to, q.sent]))[0]?.id;
    if (!t) {
      const orig = (await query<any>("SELECT enquiry_type, subject FROM enquiries WHERE id=$1", [q.eid]))[0];
      const fy = (() => { const d = new Date(q.sent); const y = d.getMonth() >= 3 ? d.getFullYear() : d.getFullYear() - 1; return `${y}-${String((y + 1) % 100).padStart(2, "0")}`; })();
      const n = (await query<{ n: number }>("SELECT COALESCE(max(substring(enquiry_no from '[0-9]+$')::int),0)::int n FROM enquiries WHERE enquiry_no LIKE $1", [`AR/ENQ/${fy}/%`]))[0].n + 1;
      t = (await query<{ id: number }>("INSERT INTO enquiries (enquiry_no, client_id, enquiry_date, source, enquiry_type, subject, stage, status) VALUES ($1,$2,$3::date,'Quotation sent (no enquiry mail found)',$4,$5,'quoted','open') RETURNING id", [`AR/ENQ/${fy}/${String(n).padStart(4, "0")}`, q.to, q.sent, orig?.enquiry_type ?? "new_roll", orig?.subject ?? null]))[0].id;
    }
    await run("UPDATE quotes SET enquiry_id=$2 WHERE id=$1", [q.qid, t]);
    await run("UPDATE emails SET enquiry_id=$2, client_id=$3 WHERE enquiry_id=$1 AND (gmail_msg_id=$4 OR (thread_id IS NOT NULL AND thread_id=$5))", [q.eid, t, q.to, q.mid, q.thread]);
    qundo.push({ qid: q.qid, from: q.eid, to: t });
  }
  fs.writeFileSync("../data/repair-links-quote-undo-2026-10-24.json", JSON.stringify(qundo));
  console.log("applied");
  process.exit(0);
})();
