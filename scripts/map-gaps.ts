// Fills the order trail from mails already linked to an enquiry: where a PO / PI / quotation mail exists for an enquiry
// that has no such record, one record is made from the earliest such mail (number from the mail, date = the mail's date, file = its PDF).
// Run with the app STOPPED.   npx tsx scripts/map-gaps.ts          -> counts only
//                              npx tsx scripts/map-gaps.ts --apply  -> writes
import { query, run } from "../src/lib/db";

const APPLY = process.argv.includes("--apply");

interface Pick { enquiry_id: number; enquiry_no: string; mid: string; day: string; ref: string | null; path: string | null; fname: string | null; cls: string }

const PICK = (cls: string[], dir: string, table: string) => `
  SELECT DISTINCT ON (m.enquiry_id) m.enquiry_id, e.enquiry_no, m.gmail_msg_id AS mid, m.sent_at::date::text AS day, m.classification AS cls,
         NULLIF(m.refs->'${cls[0] === "po" ? "po" : cls[0] === "pi" ? "pi" : "quote"}'->>0, '') AS ref,
         a.saved_path AS path, a.filename AS fname
  FROM emails m JOIN enquiries e ON e.id=m.enquiry_id AND e.duplicate_of IS NULL
  LEFT JOIN LATERAL (SELECT saved_path, filename FROM email_attachments x WHERE x.email_key=m.gmail_msg_id AND x.saved_path IS NOT NULL AND x.filename ~* '[.]pdf$' ORDER BY x.id LIMIT 1) a ON true
  WHERE m.classification IN (${cls.map((c) => `'${c}'`).join(",")}) AND m.direction ${dir}
    AND NOT EXISTS (SELECT 1 FROM ${table} t WHERE t.enquiry_id=e.id)
  ORDER BY m.enquiry_id, (a.saved_path IS NULL), m.sent_at ASC NULLS LAST`;

(async () => {
  const po = await query<Pick>(PICK(["po"], "= 'in'", "purchase_orders"));
  const pi = await query<Pick>(PICK(["pi"], "= 'out'", "proforma_invoices"));
  const qu = (await query<Pick>(PICK(["quotation", "revised_quotation"], "= 'out'", "quotes"))).filter((x) => x.path); // a quotation needs its file
  console.log(`POs to add: ${po.length} (with file ${po.filter((x) => x.path).length}, with number ${po.filter((x) => x.ref).length})`);
  console.log(`PIs to add: ${pi.length} (with file ${pi.filter((x) => x.path).length}, with number ${pi.filter((x) => x.ref).length})`);
  console.log(`Quotations to add: ${qu.length}`);
  if (!APPLY) { process.exit(0); }
  for (const x of po) await run("INSERT INTO purchase_orders (enquiry_id, po_no, po_date, pdf_url, received_via) VALUES ($1,$2,$3::date,$4,'email')", [x.enquiry_id, x.ref, x.day, x.path]);
  for (const x of pi) await run("INSERT INTO proforma_invoices (enquiry_id, pi_no, pi_date, pdf_url) VALUES ($1,$2,$3::date,$4)", [x.enquiry_id, x.ref, x.day, x.path]);
  let q = 0;
  for (const x of qu) {
    const no = x.ref ?? `MAIL/${x.enquiry_no}`;
    const rev = x.cls === "revised_quotation" ? 1 : 0;
    const r = await run(`INSERT INTO quotes (quote_no, enquiry_id, revision, quote_date, status, subtotal, sent_at, sent_via, pdf_url)
                         VALUES ($1,$2,$3,$4::date,'sent',0,$4::date,'email',$5) ON CONFLICT (quote_no, revision) DO NOTHING`, [no, x.enquiry_id, rev, x.day, x.path]);
    void r; q++;
  }
  console.log(`written: ${po.length} POs, ${pi.length} PIs, ${q} quotations`);
  process.exit(0);
})();
