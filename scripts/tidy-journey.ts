// 1) Hides an enquiry that is an exact empty copy of another (same company, same date, same rolls; the copy has no mails, quotations, documents or money).
// 2) Adds a quotation-revision record where revised-quotation mails exist for an enquiry that has fewer revisions on record than revision mails.
// App STOPPED.   npx tsx scripts/tidy-journey.ts          -> counts and examples only
//                npx tsx scripts/tidy-journey.ts --apply  -> writes
import { query, run } from "../src/lib/db";

const APPLY = process.argv.includes("--apply");

(async () => {
  // ---------- 1. exact empty copies
  const sig = `COALESCE((SELECT string_agg(lower(COALESCE(r.roll_type,''))||':'||COALESCE(r.qty,0)||':'||COALESCE(r.dia,0)||'x'||COALESCE(r.fl,0), ',' ORDER BY r.roll_type, r.dia, r.fl) FROM enquiry_rolls r WHERE r.enquiry_id=e.id),'')`;
  const busy = (a: string) => `(EXISTS (SELECT 1 FROM emails m WHERE m.enquiry_id=${a}.id) OR EXISTS (SELECT 1 FROM quotes q WHERE q.enquiry_id=${a}.id) OR EXISTS (SELECT 1 FROM documents d WHERE d.enquiry_id=${a}.id)
     OR EXISTS (SELECT 1 FROM purchase_orders p WHERE p.enquiry_id=${a}.id) OR EXISTS (SELECT 1 FROM proforma_invoices p WHERE p.enquiry_id=${a}.id)
     OR EXISTS (SELECT 1 FROM invoices i WHERE i.enquiry_id=${a}.id) OR EXISTS (SELECT 1 FROM payments p WHERE p.enquiry_id=${a}.id) OR EXISTS (SELECT 1 FROM jobcards j WHERE j.enquiry_id=${a}.id))`;
  const pairs = await query<{ keep: number; drop: number; company: string; d: string }>(
    `WITH x AS (SELECT e.id, e.client_id, e.enquiry_date, ${sig} AS sig, ${busy("e")} AS busy FROM enquiries e WHERE e.duplicate_of IS NULL)
     SELECT DISTINCT ON (b.id) a.id AS keep, b.id AS drop, c.name AS company, a.enquiry_date::text AS d
     FROM x a JOIN x b ON b.client_id=a.client_id AND b.enquiry_date=a.enquiry_date AND b.sig=a.sig AND a.sig<>'' AND a.id<>b.id AND a.busy AND NOT b.busy
     JOIN clients c ON c.id=a.client_id ORDER BY b.id, a.id`);
  console.log(`exact empty copies: ${pairs.length}`);
  for (const p of pairs.slice(0, 12)) console.log(`  keep ${p.keep}, hide ${p.drop}: ${p.company} ${p.d}`);
  if (APPLY) for (const p of pairs) await run("UPDATE enquiries SET duplicate_of=$1 WHERE id=$2 AND duplicate_of IS NULL", [p.keep, p.drop]);

  // ---------- 2. revisions that exist only as mails
  const todo = await query<{ enquiry_id: number; enquiry_no: string; base_no: string; max_rev: number; mails: number }>(
    `SELECT e.id AS enquiry_id, e.enquiry_no,
            (SELECT quote_no FROM quotes q WHERE q.enquiry_id=e.id AND NOT q.is_test ORDER BY revision, id LIMIT 1) AS base_no,
            COALESCE((SELECT max(revision) FROM quotes q WHERE q.enquiry_id=e.id AND NOT q.is_test),0)::int AS max_rev,
            (SELECT count(DISTINCT m.sent_at::date) FROM emails m WHERE m.enquiry_id=e.id AND m.direction='out' AND m.classification='revised_quotation' AND m.has_attachments)::int AS mails
     FROM enquiries e WHERE e.duplicate_of IS NULL AND EXISTS (SELECT 1 FROM quotes q WHERE q.enquiry_id=e.id AND NOT q.is_test)`);
  const need = todo.filter((t) => t.mails > t.max_rev && t.base_no);
  console.log(`enquiries with revision mails not on record: ${need.length}, revisions to add: ${need.reduce((s, t) => s + (t.mails - t.max_rev), 0)}`);
  if (!APPLY) process.exit(0);
  let added = 0;
  for (const t of need) {
    // one revision per distinct day of revised-quotation mail, oldest first, skipping the ones already on record
    const days = await query<{ mid: string; at: string; path: string | null }>(
      `SELECT DISTINCT ON (m.sent_at::date) m.gmail_msg_id AS mid, m.sent_at::text AS at,
              (SELECT a.saved_path FROM email_attachments a WHERE a.email_key=m.gmail_msg_id AND a.saved_path IS NOT NULL AND a.filename ~* '[.]pdf$' ORDER BY a.id LIMIT 1) AS path
       FROM emails m WHERE m.enquiry_id=$1 AND m.direction='out' AND m.classification='revised_quotation' AND m.has_attachments ORDER BY m.sent_at::date, m.sent_at`, [t.enquiry_id]);
    let rev = t.max_rev;
    for (const d of days.slice(t.max_rev)) {
      rev++;
      await run(`INSERT INTO quotes (quote_no, enquiry_id, revision, quote_date, status, subtotal, sent_at, sent_via, pdf_url)
                 VALUES ($1,$2,$3,$4::timestamptz::date,'sent',0,$4::timestamptz,'email',$5) ON CONFLICT (quote_no, revision) DO NOTHING`, [t.base_no, t.enquiry_id, rev, d.at, d.path]);
      added++;
    }
  }
  console.log(`revisions written: ${added}`);
  process.exit(0);
})();
