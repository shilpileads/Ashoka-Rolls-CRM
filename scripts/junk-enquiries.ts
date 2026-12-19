// Enquiries the mail importer made out of things that are not enquiries (bill instructions, ledger requests,
// exhibition mailers, shipping offers, bank / CIBIL alerts). They are taken out of every count (duplicate_of = itself).
// Nothing is deleted. Run with --apply to do it; without it only prints what it would do.
import { getDb } from "../src/lib/db";
const APPLY = process.argv.includes("--apply");
const PROMO = /(bill for .* send to|send to kheda|ledger statement|request for ledger|statement of account|expo\b|exhibition|webinar|summit|conference|visiting us|thank you|slots available|special rate|cibil|alert|newsletter|unsubscribe|introduction of|apply to be your|explore .* selling|booth|sailing|freight|shipping|discount|offer for you|insights|propaper|paperex|drupa|leap 20|printpack|webcast|invitation|register now)/i;
(async () => {
  const db = await getDb();
  const rows = (await db.query<{ id: number; ref: string; d: string | null; client: string; in_tally: boolean; subj: string | null; cls: string | null; from_addr: string | null;
      matched_by: string | null; quotes: number; pos: number; pis: number; invs: number; pays: number; rolls: number }>(`
    SELECT e.id, COALESCE(e.ref, e.enquiry_no) AS ref, e.enquiry_date::text AS d, c.name AS client, c.in_tally,
           m.subject AS subj, m.classification AS cls, m.from_addr, m.matched_by,
           (SELECT count(*)::int FROM quotes q WHERE q.enquiry_id=e.id) AS quotes,
           (SELECT count(*)::int FROM purchase_orders x WHERE x.enquiry_id=e.id) AS pos,
           (SELECT count(*)::int FROM proforma_invoices x WHERE x.enquiry_id=e.id) AS pis,
           (SELECT count(*)::int FROM invoices x WHERE x.enquiry_id=e.id) AS invs,
           (SELECT count(*)::int FROM payments x WHERE x.enquiry_id=e.id) AS pays,
           (SELECT count(*)::int FROM enquiry_rolls r WHERE r.enquiry_id=e.id AND r.dia > 0) AS rolls
    FROM enquiries e JOIN clients c ON c.id=e.client_id
    LEFT JOIN LATERAL (SELECT subject, classification, from_addr, matched_by FROM emails WHERE enquiry_id=e.id ORDER BY sent_at LIMIT 1) m ON true
    WHERE e.duplicate_of IS NULL AND e.enquiry_no LIKE 'AR/ENQ/%' AND NOT c.hidden`)).rows;

  const bucket: Record<string, typeof rows> = { junk_promo: [], junk_billing_noise: [], keep_has_records: [], keep_real_class: [], review: [] };
  for (const r of rows) {
    const commercial = r.quotes + r.pos + r.pis + r.invs + r.pays;
    const subj = r.subj ?? "";
    const realClass = ["enquiry", "quotation", "revised_quotation", "po", "pi", "regret"].includes(r.cls ?? "");
    if (commercial > 0) bucket.keep_has_records.push(r);
    else if (PROMO.test(subj) || /(noreply|no-reply|alert@|news@|newsletter|edm|mailchimp|brevo|sendgrid|campaign|bounce)/i.test(r.from_addr ?? '') || (/client_name/.test(r.matched_by ?? '') && !/@ashokaroll/i.test(r.from_addr ?? ''))) bucket.junk_promo.push(r);
    else if (!realClass && r.rolls === 0 && !/@ashokaroll/i.test(r.from_addr ?? '')) bucket.junk_billing_noise.push(r);
    else if (realClass) bucket.keep_real_class.push(r);
    else bucket.review.push(r);
  }
  for (const [k, v] of Object.entries(bucket)) console.log(`${k}: ${v.length}`);
  const show = (k: string, n = 12) => { console.log(`\n-- ${k}`); for (const r of bucket[k].slice(0, n)) console.log(`  ${r.ref} ${r.d} | ${r.client.slice(0, 32)} | ${r.cls} | ${(r.subj ?? "").slice(0, 60)} | ${r.from_addr}`); };
  show("junk_promo", 10); show("junk_billing_noise", 10); show("keep_real_class", 12); show("keep_has_records", 8); show("review", 12);

  if (APPLY) {
    const ids = [...bucket.junk_promo, ...bucket.junk_billing_noise].map((r) => r.id);
    await db.query("UPDATE enquiries SET duplicate_of = id WHERE id = ANY($1::int[])", [ids]);
    await db.query("UPDATE emails SET inbox_status='dismissed' WHERE enquiry_id = ANY($1::int[]) AND inbox_status IS NULL", [ids]);
    console.log("\napplied to", ids.length, "enquiries");
  }
  process.exit(0);
})();
