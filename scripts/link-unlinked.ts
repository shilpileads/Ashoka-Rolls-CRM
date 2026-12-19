// Links mails that have no enquiry yet (PO / PI / quotation / payment mails) to a company by the other party's email address,
// then to that company's nearest enquiry in time. Marked matched_by='gap-fill' so it can be undone.
// App STOPPED.   npx tsx scripts/link-unlinked.ts          -> counts
//                npx tsx scripts/link-unlinked.ts --apply   -> writes
import { query, run } from "../src/lib/db";
const APPLY = process.argv.includes("--apply");
const FREE = /^(gmail|yahoo|yahoo\.co\.in|rediffmail|hotmail|outlook|live|icloud|aol|protonmail|ymail)\./i;
interface M { gmail_msg_id: string; direction: string; from_addr: string | null; to_addr: string | null; cc_addr: string | null; d: string; classification: string }
const addrs = (s: string | null) => (s ?? "").toLowerCase().match(/[a-z0-9._%+\-']+@[a-z0-9.\-]+\.[a-z]{2,}/g) ?? [];
const own = (a: string) => /@(ashokarolls\.com|ashokagroup|amdllp|credflow)/.test(a);
(async () => {
  const mails = await query<M>("SELECT gmail_msg_id, direction, from_addr, to_addr, cc_addr, sent_at::date::text AS d, classification FROM emails WHERE enquiry_id IS NULL AND classification IN ('po','pi','quotation','revised_quotation','invoice','payment') AND direction IN ('in','out')");
  const byEmail = new Map((await query<{ email: string; client_id: number }>("SELECT lower(email) AS email, client_id FROM contacts WHERE email IS NOT NULL AND email<>''")).map((r) => [r.email, r.client_id]));
  const dom = new Map<string, Set<number>>();
  for (const [e, c] of byEmail) { const d = e.split("@")[1]; if (!d || FREE.test(d) || own(e)) continue; (dom.get(d) ?? dom.set(d, new Set()).get(d)!).add(c); }
  const enqs = await query<{ id: number; client_id: number; d: string; status: string }>("SELECT id, client_id, enquiry_date::text AS d, status FROM enquiries WHERE duplicate_of IS NULL ORDER BY enquiry_date");
  const byClient = new Map<number, typeof enqs>();
  for (const e of enqs) (byClient.get(e.client_id) ?? byClient.set(e.client_id, []).get(e.client_id)!).push(e);
  const day = (s: string) => Date.parse(s) / 86_400_000;
  let linked = 0, noClient = 0, noEnq = 0;
  const per: Record<string, number> = {};
  for (const m of mails) {
    const cand = (m.direction === "in" ? addrs(m.from_addr) : [...addrs(m.to_addr), ...addrs(m.cc_addr)]).filter((a) => !own(a));
    let client: number | null = null;
    for (const a of cand) { if (byEmail.has(a)) { client = byEmail.get(a)!; break; } }
    if (client === null) for (const a of cand) { const s = dom.get(a.split("@")[1]); if (s && s.size === 1) { client = [...s][0]; break; } }
    if (client === null) { noClient++; continue; }
    const list = byClient.get(client) ?? [];
    const t = day(m.d);
    // the latest enquiry on or before the mail (a week's grace), within a year; else the nearest one after it within 60 days
    let pick = [...list].reverse().find((e) => day(e.d) <= t + 7 && t - day(e.d) <= 365);
    if (!pick) pick = list.find((e) => day(e.d) > t && day(e.d) - t <= 60);
    if (!pick) { noEnq++; continue; }
    linked++; per[m.classification] = (per[m.classification] ?? 0) + 1;
    if (APPLY) await run("UPDATE emails SET enquiry_id=$2, client_id=$3, matched_by='gap-fill' WHERE gmail_msg_id=$1", [m.gmail_msg_id, pick.id, client]);
  }
  console.log(`unlinked mails ${mails.length}: linked ${linked} ${JSON.stringify(per)}, company unknown ${noClient}, company has no suitable enquiry ${noEnq}${APPLY ? " (written)" : ""}`);
  process.exit(0);
})();
