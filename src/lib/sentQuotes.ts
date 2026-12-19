import { query, run } from "./db";
import { clearCache } from "./cache";

/**
 * Records, by itself, every quotation WE SENT that is not on the enquiry's quotation list.
 * A quotation is recognised by what is IN the PDF of our own sent mail (our letterhead + "quotation / offer" + our number ARLLP/.../Q-nnn/yy-yy, a space inside the number allowed).
 * It does not depend on a Gmail label, so it also covers mails that live in other mailboxes (Manoj, Mohit, info, sales). Runs with every mail sync; cheap when nothing is missing.
 * Only mails since 1 April 2026 (this financial year), only our own sent mail, never a number that is already on a quotation (this or another enquiry).
 */
const MONTHS = ["january", "february", "march", "april", "may", "june", "july", "august", "september", "october", "november", "december"];

export async function recordSentQuotations(): Promise<number> {
  const rows = await query<{ filename: string; saved_path: string; text_content: string | null; enquiry_id: number; sent_at: string }>(
    `SELECT a.filename, a.saved_path, a.text_content, m.enquiry_id, m.sent_at::text AS sent_at
     FROM email_attachments a JOIN emails m ON m.gmail_msg_id=a.email_key
     JOIN enquiries e ON e.id=m.enquiry_id AND e.duplicate_of IS NULL
     WHERE a.filename ~* '\\.pdf$' AND a.saved_path IS NOT NULL AND m.direction='out' AND m.from_addr ILIKE '%@ashokarolls.com%' AND m.sent_at >= '2026-04-01'
       AND a.text_content ~* 'ARLLP/[A-Za-z0-9]+/(Q-[0-9]+|[0-9]{4}-[0-9]{2})'
       AND NOT EXISTS (SELECT 1 FROM quotes x WHERE x.pdf_url=a.saved_path AND NOT x.is_test)
     ORDER BY m.sent_at`);
  if (!rows.length) return 0;
  const seen = new Set<string>(); let added = 0;
  for (const r of rows) {
    const t = String(r.text_content ?? "").replace(/\s+/g, " ");
    const qno = (t.match(/ARLLP\/[A-Z]\/Q-\d+\/\d{2}-\d{2}/i)?.[0] ?? t.match(/ARLLP\/[A-Za-z0-9]+\/\d{4}-\d{2}\/\s?[A-Za-z]*\d+(?:-Q\b)?/i)?.[0] ?? null)?.replace(/\s+/g, "") ?? null;
    const ours = /ashoka\s+rolls/i.test(t) && (/\b(offer|quotation)\b/i.test(t) || !!qno) && !/purchase\s+order|proforma\s+invoice/i.test(t.slice(0, 600));
    if (!ours || !qno || seen.has(qno.toLowerCase())) continue;
    seen.add(qno.toLowerCase());
    if ((await query("SELECT 1 FROM quotes WHERE lower(quote_no)=lower($1) AND enquiry_id=$2 AND NOT is_test LIMIT 1", [qno, r.enquiry_id])).length) continue;   // already on this enquiry (a revision of it is made by hand)
    if ((await query("SELECT 1 FROM quotes WHERE lower(quote_no)=lower($1) AND NOT is_test LIMIT 1", [qno])).length) continue;                                    // the number belongs to another enquiry: left for a person
    const dm = t.match(/(\d{1,2})\s+([A-Za-z]+),?\s+(20\d{2})/); const mi = dm ? MONTHS.indexOf(dm[2].toLowerCase()) : -1;
    const dn = t.match(/\b(\d{1,2})[.\/-](\d{1,2})[.\/-](20\d{2})\b/);
    const qdate = dm && mi >= 0 ? `${dm[3]}-${String(mi + 1).padStart(2, "0")}-${dm[1].padStart(2, "0")}` : dn && +dn[2] >= 1 && +dn[2] <= 12 ? `${dn[3]}-${dn[2].padStart(2, "0")}-${dn[1].padStart(2, "0")}` : r.sent_at.slice(0, 10);
    const usd = /\$\s?[\d,]+(?:\.\d+)?/.test(t);
    const tot = [...t.matchAll(/\$\s?([\d,]+\.\d{2})/g)].map((x) => x[1]).sort((a, b) => parseFloat(b.replace(/,/g, "")) - parseFloat(a.replace(/,/g, "")))[0] ?? null;
    const rupee = [...t.matchAll(/\b(\d{1,3})\s+([\d,]{4,})\s*\/-\s*Each/gi)].reduce((s, x) => s + parseInt(x[1], 10) * parseInt(x[2].replace(/,/g, ""), 10), 0);
    await run(`INSERT INTO quotes (quote_no, enquiry_id, revision, quote_date, status, pdf_url, sent_at, sent_via, own_pdf, subtotal, internal_notes)
               VALUES ($1,$2,0,$3::date,'sent',$4,$5::timestamptz,'email',true,$6,$7)`,
      [qno, r.enquiry_id, qdate, r.saved_path, `${qdate}T12:00:00+05:30`, usd ? 0 : rupee || parseFloat((tot ?? "0").replace(/,/g, "")), usd && tot ? `Offer in US dollars: $${tot}. Recorded from the offer PDF in our sent mail.` : "Recorded from the offer PDF in our sent mail."]);
    await run("UPDATE enquiries SET stage=CASE WHEN stage='enquiry' THEN 'quoted' ELSE stage END, status=CASE WHEN status='lost' THEN 'open' ELSE status END WHERE id=$1", [r.enquiry_id]);
    await run("INSERT INTO activity (enquiry_id, action, detail) VALUES ($1,'Quotation recorded from the offer PDF (found in our sent mail)',$2)", [r.enquiry_id, qno + (usd && tot ? " · $" + tot : "")]);
    added++;
  }
  if (added) clearCache();
  return added;
}

/**
 * Records a proforma invoice from what the CLIENT's mail quotes: our own PI number (ARLLP/PI/E-053/26-27, with its date) in the text of a client mail on the enquiry.
 * Our sent PI itself often lives in a mailbox the app cannot read (the sales manager's own); the client's reply or payment mail still names it.
 * No amount is guessed (the PI PDF is not here); the number and date are what the client quoted. Never a number that is already on any PI. Only mails since 1 April 2026.
 */
export async function recordQuotedPIs(): Promise<number> {
  // a PI the client quotes was sent to the client: it is marked as sent on its own date
  await run("UPDATE proforma_invoices SET sent_via='email', sent_on=pi_date WHERE source='mail' AND sent_on IS NULL AND pi_date IS NOT NULL");
  const rows = await query<{ enquiry_id: number; sent_at: string; body: string }>(
    `SELECT m.enquiry_id, m.sent_at::text AS sent_at, left(COALESCE(m.body_text,''), 6000) AS body
     FROM emails m JOIN enquiries e ON e.id=m.enquiry_id AND e.duplicate_of IS NULL AND e.status <> 'lost'
     WHERE m.direction='in' AND m.sent_at >= '2026-04-01' AND m.body_text ~* 'ARLLP/PI/[A-Za-z0-9-]+/[0-9]{2}-[0-9]{2}'
     ORDER BY m.sent_at`);
  if (!rows.length) return 0;
  let added = 0;
  const norm = (x: string) => x.toUpperCase().replace(/[^A-Z0-9]/g, "");
  for (const r of rows) {
    const m = r.body.match(/ARLLP\/PI\/[A-Za-z0-9-]+\/\d{2}-\d{2}/i);
    if (!m) continue;
    const no = m[0].toUpperCase();
    if ((await query("SELECT 1 FROM proforma_invoices WHERE regexp_replace(upper(COALESCE(pi_no,'')),'[^A-Z0-9]','','g')=$1 LIMIT 1", [norm(no)])).length) continue;
    const after = r.body.slice(r.body.toUpperCase().indexOf(no), r.body.toUpperCase().indexOf(no) + 120);
    const d = after.match(/(?:dated|dt\.?)\s*(\d{1,2})[.\/-](\d{1,2})[.\/-](20\d{2})/i);
    const date = d && +d[2] >= 1 && +d[2] <= 12 ? `${d[3]}-${d[2].padStart(2, "0")}-${d[1].padStart(2, "0")}` : r.sent_at.slice(0, 10);
    await run("INSERT INTO proforma_invoices (enquiry_id, pi_no, pi_date, amount, source, sent_via, sent_on) VALUES ($1,$2,$3::date,NULL,'mail','email',$3::date)", [r.enquiry_id, no, date]);
    await run("UPDATE enquiries SET stage='pi' WHERE id=$1 AND stage IN ('enquiry','quoted','revised','po')", [r.enquiry_id]);
    await run("INSERT INTO activity (enquiry_id, action, detail) VALUES ($1,'Proforma invoice recorded from the client mail (our PI number quoted)',$2)", [r.enquiry_id, `${no} dated ${date}`]);
    added++;
  }
  if (added) clearCache();
  return added;
}
