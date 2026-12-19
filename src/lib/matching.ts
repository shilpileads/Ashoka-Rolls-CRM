// Ties the records of one job together: quotation -> PO -> PI -> invoice -> payment, and the mails behind them.
// Strong evidence is applied automatically and written to match_log (so it can be undone); doubtful cases become suggestions for a person to confirm.
import { one, query, run } from "./db";
import { askJson } from "./triage";

export async function ensureMatchTables() {
  await run("CREATE TABLE IF NOT EXISTS match_log (id serial PRIMARY KEY, at timestamptz DEFAULT now(), kind text NOT NULL, subject_id int NOT NULL, was int, now int, reason text)");
  await run(`CREATE TABLE IF NOT EXISTS match_suggestions (id serial PRIMARY KEY, kind text NOT NULL, subject_id int NOT NULL, subject_label text, candidate_id int, candidate_label text, reason text,
    status text NOT NULL DEFAULT 'pending', created_at timestamptz DEFAULT now(), UNIQUE (kind, subject_id, candidate_id))`);
  await run("ALTER TABLE payments ADD COLUMN IF NOT EXISTS confirm_mail text");
}

const PLACEHOLDER = "(e.source IN ('Tally','Invoice (Credflow)') OR e.enquiry_no LIKE 'TLY/%')";
const REAL = "(COALESCE(e.source,'') NOT IN ('Tally','Invoice (Credflow)') AND e.enquiry_no NOT LIKE 'TLY/%')";
const TOL = 0.015;
const close = (a: number, b: number) => b > 0 && Math.abs(a - b) <= TOL * a;
const day = (s: string) => Date.parse(s.slice(0, 10)) / 86_400_000;

// ---------------------------------------------------------------------------------------------------------------------------------------------------
/** From mails already linked to an enquiry: where a PO / PI / quotation mail exists but the enquiry has no such record, make one (number, date and PDF from the mail). */
export async function fillGapsFromMails(log: (s: string) => void): Promise<void> {
  const pick = (cls: string[], dir: string, table: string, refKey: string) => `
    SELECT DISTINCT ON (m.enquiry_id) m.enquiry_id, e.enquiry_no, m.sent_at::date::text AS day, m.classification AS cls, NULLIF(m.refs->'${refKey}'->>0,'') AS ref, a.saved_path AS path
    FROM emails m JOIN enquiries e ON e.id=m.enquiry_id AND e.duplicate_of IS NULL
    LEFT JOIN LATERAL (SELECT saved_path FROM email_attachments x WHERE x.email_key=m.gmail_msg_id AND x.saved_path IS NOT NULL AND x.filename ~* '[.]pdf$' ORDER BY x.id LIMIT 1) a ON true
    WHERE m.classification IN (${cls.map((c) => `'${c}'`).join(",")}) AND m.direction ${dir} AND NOT EXISTS (SELECT 1 FROM ${table} t WHERE t.enquiry_id=e.id)
    ORDER BY m.enquiry_id, (a.saved_path IS NULL), m.sent_at ASC NULLS LAST`;
  type P = { enquiry_id: number; enquiry_no: string; day: string; cls: string; ref: string | null; path: string | null };
  const po = await query<P>(pick(["po"], "= 'in'", "purchase_orders", "po"));
  const pi = await query<P>(pick(["pi"], "= 'out'", "proforma_invoices", "pi"));
  const qu = (await query<P>(pick(["quotation", "revised_quotation"], "= 'out'", "quotes", "quote"))).filter((x) => x.path);
  for (const x of po) await run("INSERT INTO purchase_orders (enquiry_id, po_no, po_date, pdf_url, received_via) VALUES ($1,$2,$3::date,$4,'email')", [x.enquiry_id, x.ref, x.day, x.path]);
  for (const x of pi.filter((y) => y.ref)) await run("INSERT INTO proforma_invoices (enquiry_id, pi_no, pi_date, pdf_url) VALUES ($1,$2,$3::date,$4)", [x.enquiry_id, x.ref, x.day, x.path]);
  for (const x of qu) await run(`INSERT INTO quotes (quote_no, enquiry_id, revision, quote_date, status, subtotal, sent_at, sent_via, pdf_url) VALUES ($1,$2,$3,$4::date,'sent',0,$4::date,'email',$5) ON CONFLICT (quote_no, revision) DO NOTHING`,
    [x.ref ?? `MAIL/${x.enquiry_no}`, x.enquiry_id, x.cls === "revised_quotation" ? 1 : 0, x.day, x.path]);
  log(`records made from mails: ${po.length} POs, ${pi.length} PIs, ${qu.length} quotations`);
}

// ---------------------------------------------------------------------------------------------------------------------------------------------------
interface Inv { id: number; enquiry_id: number; client_id: number; no: string | null; d: string; amt: number; label: string }
interface Cand { id: number; client_id: number; no: string; value: number; anchor: string; has_inv: boolean }

/** Tax invoices that sit on a placeholder (made from the invoice itself) are moved onto the real enquiry they belong to, when the records prove it. */
export async function matchInvoices(log: (s: string) => void): Promise<void> {
  await ensureMatchTables();
  const invs = await query<Inv>(
    `SELECT i.id, i.enquiry_id, e.client_id, i.invoice_no AS no, i.invoice_date::text AS d, i.amount::float8 AS amt, e.enquiry_no AS label FROM invoices i JOIN enquiries e ON e.id=i.enquiry_id
     WHERE e.duplicate_of IS NULL AND ${PLACEHOLDER} AND i.amount > 0 AND i.invoice_date IS NOT NULL ORDER BY i.invoice_date`);
  const cands = await query<Cand>(
    `SELECT e.id, e.client_id, e.enquiry_no AS no,
            GREATEST(COALESCE((SELECT sum(p.value) FROM purchase_orders p WHERE p.enquiry_id=e.id),0), COALESCE((SELECT q.subtotal FROM quotes q WHERE q.enquiry_id=e.id AND NOT q.is_test ORDER BY q.revision DESC, q.id DESC LIMIT 1),0))::float8 AS value,
            COALESCE((SELECT min(p.po_date) FROM purchase_orders p WHERE p.enquiry_id=e.id), (SELECT min(q.quote_date) FROM quotes q WHERE q.enquiry_id=e.id AND NOT q.is_test), e.enquiry_date)::text AS anchor,
            EXISTS (SELECT 1 FROM invoices i WHERE i.enquiry_id=e.id) AS has_inv
     FROM enquiries e WHERE e.duplicate_of IS NULL AND ${REAL}
       AND (EXISTS (SELECT 1 FROM purchase_orders p WHERE p.enquiry_id=e.id) OR EXISTS (SELECT 1 FROM quotes q WHERE q.enquiry_id=e.id AND NOT q.is_test))`);
  const byClient = new Map<number, Cand[]>();
  for (const c of cands) (byClient.get(c.client_id) ?? byClient.set(c.client_id, []).get(c.client_id)!).push(c);
  const taken = new Set(cands.filter((c) => c.has_inv).map((c) => c.id));
  let moved = 0, suggested = 0; const touched = new Set<number>();
  for (const iv of invs) {
    const list = (byClient.get(iv.client_id) ?? []).map((c) => ({ c, gap: day(iv.d) - day(c.anchor) })).filter((x) => x.gap >= -5 && x.gap <= 540);
    if (!list.length) continue;
    let pick: { c: Cand; why: string } | null = null;
    const amt = list.filter((x) => close(iv.amt, x.c.value * 1.18) || close(iv.amt, x.c.value)).sort((a, b) => a.gap - b.gap);
    if (amt.length && (amt.length === 1 || amt[1].gap - amt[0].gap >= 7)) pick = { c: amt[0].c, why: "amount agrees with the quotation / PO" };
    else if (!amt.length) {
      const free = list.filter((x) => !taken.has(x.c.id));
      const sane = free.filter((x) => x.c.value === 0 || (iv.amt / (x.c.value * 1.18) > 0.4 && iv.amt / (x.c.value * 1.18) < 2.5));
      if (sane.length === 1) pick = { c: sane[0].c, why: "the only open quoted / ordered enquiry of this company in the window" };
      else if (sane.length >= 2 && sane.length <= 4) {
        for (const x of sane) { await run("INSERT INTO match_suggestions (kind, subject_id, subject_label, candidate_id, candidate_label, reason) VALUES ('invoice',$1,$2,$3,$4,$5) ON CONFLICT DO NOTHING", [iv.id, `${iv.no ?? "invoice"} ${iv.d} Rs ${Math.round(iv.amt).toLocaleString("en-IN")}`, x.c.id, `${x.c.no} (${x.gap} days before)`, "several enquiries of this company could be it"]); }
        suggested++;
      }
    }
    if (!pick) continue;
    await run("UPDATE invoices SET enquiry_id=$2 WHERE id=$1", [iv.id, pick.c.id]);
    await run("UPDATE payments SET enquiry_id=$2 WHERE invoice_id=$1", [iv.id, pick.c.id]);
    await run("INSERT INTO match_log (kind, subject_id, was, now, reason) VALUES ('invoice',$1,$2,$3,$4)", [iv.id, iv.enquiry_id, pick.c.id, pick.why]);
    taken.add(pick.c.id); touched.add(iv.enquiry_id); moved++;
  }
  const hidden = await query<{ id: number }>(
    `UPDATE enquiries e SET duplicate_of=e.id WHERE e.duplicate_of IS NULL AND ${PLACEHOLDER} AND e.id = ANY($1::int[])
       AND NOT EXISTS (SELECT 1 FROM invoices x WHERE x.enquiry_id=e.id) AND NOT EXISTS (SELECT 1 FROM payments x WHERE x.enquiry_id=e.id) AND NOT EXISTS (SELECT 1 FROM quotes x WHERE x.enquiry_id=e.id)
       AND NOT EXISTS (SELECT 1 FROM purchase_orders x WHERE x.enquiry_id=e.id) AND NOT EXISTS (SELECT 1 FROM emails x WHERE x.enquiry_id=e.id) RETURNING e.id`, [[...touched]]);
  log(`invoices moved onto their real enquiry: ${moved}; left for a person to choose: ${suggested}; empty placeholders hidden: ${hidden.length}`);
}

// ---------------------------------------------------------------------------------------------------------------------------------------------------
/** A PO that sits on an enquiry with no quotation, while the same company has quoted enquiries with no PO: the AI reads the PO and says which enquiry it is. */
export async function matchPurchaseOrders(log: (s: string) => void): Promise<void> {
  await ensureMatchTables();
  const pos = await query<{ id: number; enquiry_id: number; client_id: number; po_no: string | null; d: string | null; value: number | null; path: string | null; label: string }>(
    `SELECT p.id, p.enquiry_id, e.client_id, p.po_no, COALESCE(p.po_date, e.enquiry_date)::text AS d, p.value::float8 AS value, p.pdf_url AS path, e.enquiry_no || ' ' || COALESCE(left(e.subject,60),'') AS label
     FROM purchase_orders p JOIN enquiries e ON e.id=p.enquiry_id WHERE e.duplicate_of IS NULL AND ${REAL} AND NOT EXISTS (SELECT 1 FROM quotes q WHERE q.enquiry_id=e.id AND NOT q.is_test)
       AND NOT EXISTS (SELECT 1 FROM match_log l WHERE l.kind='po' AND l.subject_id=p.id) AND NOT EXISTS (SELECT 1 FROM match_suggestions s WHERE s.kind='po' AND s.subject_id=p.id)`);
  let moved = 0, asked = 0, suggested = 0;
  for (const po of pos) {
    const cands = await query<{ id: number; no: string; d: string; subj: string | null; rolls: string; quotes: string }>(
      `SELECT e2.id, e2.enquiry_no AS no, e2.enquiry_date::text AS d, left(e2.subject,80) AS subj,
              COALESCE((SELECT string_agg(COALESCE(r.roll_type,'?')||' x'||COALESCE(r.qty,1)||COALESCE(' '||r.dia::text||'x'||r.fl::text,''), '; ') FROM enquiry_rolls r WHERE r.enquiry_id=e2.id),'') AS rolls,
              COALESCE((SELECT string_agg(q.quote_no, ', ') FROM quotes q WHERE q.enquiry_id=e2.id AND NOT q.is_test),'') AS quotes
       FROM enquiries e2 WHERE e2.client_id=$1 AND e2.id<>$2 AND e2.duplicate_of IS NULL AND EXISTS (SELECT 1 FROM quotes q WHERE q.enquiry_id=e2.id AND NOT q.is_test)
         AND NOT EXISTS (SELECT 1 FROM purchase_orders p2 WHERE p2.enquiry_id=e2.id) AND e2.enquiry_date BETWEEN $3::date - 400 AND $3::date + 10 ORDER BY e2.enquiry_date DESC LIMIT 5`, [po.client_id, po.enquiry_id, po.d]);
    if (!cands.length) continue;
    const doc = po.path ? (await one<{ t: string | null }>("SELECT left(text_content, 1500) AS t FROM email_attachments WHERE saved_path=$1 LIMIT 1", [po.path]))?.t : null;
    const mail = doc ? null : (await one<{ t: string | null }>("SELECT left(body_text, 900) AS t FROM emails WHERE enquiry_id=$1 AND classification='po' ORDER BY sent_at LIMIT 1", [po.enquiry_id]))?.t;
    const prompt = `A customer sent Ashoka Rolls this purchase order. Which of the quotation enquiries listed below is it the order for? Compare what is ordered (roller names, sizes, quantities, work) with each enquiry.
Reply with ONE JSON object only: {"enquiry_no": string|null, "confidence": number}. Use null if none clearly fits or you cannot tell. Never guess.

PURCHASE ORDER (${po.po_no ?? "no number"}, ${po.d}${po.value ? `, value ${po.value}` : ""}):
${(doc ?? mail ?? "(no text available)").replace(/\s+/g, " ").slice(0, 1400)}

ENQUIRIES:
${cands.map((c) => `- ${c.no} (${c.d}) ${c.subj ?? ""} | rolls: ${c.rolls || "n/a"} | quotations: ${c.quotes}`).join("\n")}`;
    const r = (await askJson(prompt, 200)) as { enquiry_no?: string | null; confidence?: number } | null; asked++;
    const hit = r?.enquiry_no ? cands.find((c) => c.no === r.enquiry_no) : undefined;
    if (hit && (r?.confidence ?? 0) >= 0.8) {
      await run("UPDATE purchase_orders SET enquiry_id=$2 WHERE id=$1", [po.id, hit.id]);
      await run("UPDATE emails SET enquiry_id=$2 WHERE enquiry_id=$1 AND classification='po'", [po.enquiry_id, hit.id]);
      await run("INSERT INTO match_log (kind, subject_id, was, now, reason) VALUES ('po',$1,$2,$3,$4)", [po.id, po.enquiry_id, hit.id, `the PO's items match ${hit.no} (AI, ${Math.round((r?.confidence ?? 0) * 100)}%)`]);
      moved++;
    } else {
      for (const c of cands.slice(0, 3)) await run("INSERT INTO match_suggestions (kind, subject_id, subject_label, candidate_id, candidate_label, reason) VALUES ('po',$1,$2,$3,$4,$5) ON CONFLICT DO NOTHING", [po.id, `PO ${po.po_no ?? ""} ${po.d} (on ${po.label})`, c.id, `${c.no} ${c.subj ?? ""}`, "could not be told from the PO alone"]);
      suggested++;
    }
  }
  log(`POs checked: ${asked}; moved to the right enquiry: ${moved}; left for a person to choose: ${suggested}`);
}

// ---------------------------------------------------------------------------------------------------------------------------------------------------
/** A customer's payment advice mail names an amount; if a Tally receipt for the same company, date and amount exists, the mail confirms it. */
export async function confirmPayments(log: (s: string) => void): Promise<void> {
  await ensureMatchTables();
  const mails = await query<{ id: string; client_id: number; d: string; text: string }>(
    `SELECT m.gmail_msg_id AS id, m.client_id, m.sent_at::date::text AS d, COALESCE(m.body_text,'') || ' ' || COALESCE((SELECT string_agg(left(a.text_content, 3000), ' ') FROM email_attachments a WHERE a.email_key=m.gmail_msg_id), '') AS text
     FROM emails m WHERE m.classification='payment' AND m.direction='in' AND m.client_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM payments p WHERE p.confirm_mail=m.gmail_msg_id)`);
  const amounts = (t: string) => [...t.matchAll(/(?:inr|rs\.?|₹)\s*([\d,]{4,}(?:\.\d{1,2})?)/gi)].map((m) => parseFloat(m[1].replace(/,/g, ""))).filter((n) => n >= 1000);
  let confirmed = 0, noReceipt = 0;
  for (const m of mails) {
    const am = [...new Set(amounts(m.text))]; if (!am.length) continue;
    const hit = await one<{ id: number }>("SELECT id FROM payments WHERE enquiry_id IN (SELECT id FROM enquiries WHERE client_id=$1) AND confirm_mail IS NULL AND paid_on BETWEEN $2::date - 6 AND $2::date + 6 AND amount = ANY($3::float8[]) ORDER BY abs(paid_on - $2::date) LIMIT 1", [m.client_id, m.d, am]);
    if (hit) { await run("UPDATE payments SET confirm_mail=$2 WHERE id=$1", [hit.id, m.id]); confirmed++; } else noReceipt++;
  }
  log(`payment advices read: ${mails.length}; matched to a Tally receipt: ${confirmed}; advised but no matching receipt: ${noReceipt}`);
}
