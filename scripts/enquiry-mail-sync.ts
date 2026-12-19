// Every enquiry that has a quotation should show the client's enquiry mail and its date. Many enquiry mails were synced but never linked.
// Rule (cautious): an inbound enquiry mail with no enquiry, from the client's own address (or company domain), received in the 30 days up to the enquiry's FIRST quotation,
// is linked to that enquiry (together with the rest of its conversation) and the enquiry date becomes that mail's date. No mail found: nothing is touched.
// Usage:  npx tsx scripts/enquiry-mail-sync.ts          (read-only: prints what it would do + writes data/enquiry-mail-sync-proposal.md)
//         npx tsx scripts/enquiry-mail-sync.ts --apply  (does it; undo file data/enquiry-mail-sync-undo-2026-11-04.json)
// @ts-nocheck
import { getDb } from "../src/lib/db";
import fs from "node:fs";

const FREE = /^(gmail|googlemail|yahoo|hotmail|outlook|rediffmail|ymail|live|aol|icloud|protonmail|yahoo\.co)\./i;
(async () => {
  const apply = process.argv.includes("--apply");
  const db = await getDb();
  const q = async (s: string, p: unknown[] = []) => (await db.query<any>(s, p)).rows;
  // enquiries that have a quotation but no inbound mail linked yet
  const enqs = await q(`
    SELECT e.id, e.client_id, e.enquiry_date::text d, e.ref, left(c.name,40) cname,
           (SELECT min(COALESCE(q.sent_at, q.handed_at, q.quote_date::timestamptz)) FROM quotes q WHERE q.enquiry_id=e.id AND NOT q.is_test) fq
    FROM enquiries e JOIN clients c ON c.id=e.client_id
    WHERE e.duplicate_of IS NULL AND NOT c.hidden
      AND EXISTS (SELECT 1 FROM quotes q WHERE q.enquiry_id=e.id AND NOT q.is_test)
      AND NOT EXISTS (SELECT 1 FROM emails m WHERE m.enquiry_id=e.id AND m.direction='in')`);
  const mails = await q(`SELECT gmail_msg_id, thread_id, sent_at, lower(from_addr) f, left(subject,70) subj FROM emails WHERE direction='in' AND enquiry_id IS NULL AND classification='enquiry' ORDER BY sent_at`);
  const addrOf = (s: string) => (String(s || "").match(/[\w.+-]+@[\w.-]+\.\w+/) || [""])[0].toLowerCase();
  const contactsOf = new Map<number, { emails: Set<string>; doms: Set<string> }>();
  const cl = async (id: number) => {
    if (!contactsOf.has(id)) {
      const r = await q("SELECT lower(email) e FROM contacts WHERE client_id=$1 AND email IS NOT NULL", [id]);
      const emails = new Set(r.map((x: any) => x.e)), doms = new Set([...emails].map((a) => a.split("@")[1]).filter((d) => d && !FREE.test(d)));
      contactsOf.set(id, { emails, doms });
    }
    return contactsOf.get(id)!;
  };
  const taken = new Set<number>();
  const plan: any[] = [];
  for (const m of mails) {
    const from = addrOf(m.f);
    if (!from || /ashokarolls|credflow|amdllp/.test(from)) continue;
    const dom = from.split("@")[1];
    const cands: any[] = [];
    for (const e of enqs) {
      if (taken.has(e.id) || !e.fq) continue;
      const gapDays = (new Date(e.fq).getTime() - new Date(m.sent_at).getTime()) / 86400000;
      if (gapDays < -1 || gapDays > 30) continue;
      const c = await cl(e.client_id);
      if (c.emails.has(from) || (dom && !FREE.test(dom) && c.doms.has(dom))) cands.push({ e, gapDays });
    }
    if (!cands.length) continue;
    cands.sort((a, b) => a.gapDays - b.gapDays);
    const best = cands[0];
    taken.add(best.e.id);
    plan.push({ mail: m, e: best.e, gapDays: Math.round(best.gapDays * 10) / 10 });
  }
  let md = `# Linking enquiry mails to enquiries that have a quotation\n\n${enqs.length} enquiries with a quotation have no enquiry mail linked. ${plan.length} can be linked to an inbound enquiry mail from the client received up to 30 days before their first quotation.\n\n`;
  for (const p of plan) md += `- ${p.e.cname} (${p.e.ref ?? "enquiry " + p.e.id}): mail ${String(p.mail.sent_at).slice(0, 10)} "${p.mail.subj}" -> first quotation ${String(p.e.fq).slice(0, 10)} (${p.gapDays} d later); enquiry date ${p.e.d} -> ${new Date(p.mail.sent_at).toISOString().slice(0, 10)}\n`;
  fs.writeFileSync("../data/enquiry-mail-sync-proposal.md", md);
  console.log(`enquiries needing a mail: ${enqs.length} | linkable: ${plan.length}`);
  plan.slice(0, 6).forEach((p) => console.log(" -", p.e.cname, "|", String(p.mail.sent_at).slice(0, 10), p.mail.subj.slice(0, 40), "| quoted", String(p.e.fq).slice(0, 10)));
  if (!apply) { console.log("(read-only: nothing changed)"); process.exit(0); }

  const undo: any = { mails: [], enquiries: [] };
  await db.query("BEGIN");
  try {
    for (const p of plan) {
      const thr = p.mail.thread_id ? await q("SELECT gmail_msg_id, enquiry_id, client_id FROM emails WHERE thread_id=$1 AND enquiry_id IS NULL", [p.mail.thread_id]) : [{ gmail_msg_id: p.mail.gmail_msg_id, enquiry_id: null, client_id: null }];
      for (const t of thr) {
        undo.mails.push({ id: t.gmail_msg_id, enquiry_id: t.enquiry_id, client_id: t.client_id });
        await db.query("UPDATE emails SET enquiry_id=$2, client_id=COALESCE(client_id,$3) WHERE gmail_msg_id=$1", [t.gmail_msg_id, p.e.id, p.e.client_id]);
      }
      const day = new Date(p.mail.sent_at).toISOString().slice(0, 10);
      if (day !== p.e.d) {
        undo.enquiries.push({ id: p.e.id, d: p.e.d });
        await db.query("UPDATE enquiries SET enquiry_date=$2::date WHERE id=$1", [p.e.id, day]);
      }
    }
    await db.query("COMMIT");
    fs.writeFileSync("../data/enquiry-mail-sync-undo-2026-11-04.json", JSON.stringify(undo));
    console.log(`applied: ${plan.length} enquiries linked to their mail, ${undo.enquiries.length} enquiry dates set from the mail, ${undo.mails.length} mails linked`);
  } catch (e) { await db.query("ROLLBACK"); console.log("FAILED", String(e.message)); }
  process.exit(0);
})();
