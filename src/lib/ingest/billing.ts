// Reads Credflow tax-invoice PDFs and ledger statements into invoices, clients and receivables.
import type { PGlite } from "@electric-sql/pglite";

export interface ParsedInvoice {
  no: string; date: string | null; buyer: string | null; gstin: string | null; state: string | null;
  items: string[]; taxable: number | null; tax: number | null; total: number | null; creditDays: number | null;
}

const money = (s: string) => parseFloat(s.replace(/,/g, ""));
const isoDate = (d: string, m: string, y: string) => {
  const yy = y.length === 2 ? (parseInt(y, 10) > 50 ? "19" : "20") + y : y;
  return `${yy}-${m.padStart(2, "0")}-${d.padStart(2, "0")}`;
};

/** One PDF can hold several invoices (one per page group): split on the "Tax Invoice" header. */
export function parseInvoices(text: string): ParsedInvoice[] {
  const parts = text.split(/(?=Tax Invoice\s*\n(?:eInvoice[\s\S]{0,400}?)?Ashoka Rolls LLP)/i).filter((p) => /Invoice No/i.test(p));
  const out: ParsedInvoice[] = [];
  const seen = new Set<string>();
  for (const p of parts) {
    const no = /Invoice No\.?\s*\n?\s*([A-Z]{1,4}\/\d{2}-\d{2}\/\d+)/i.exec(p)?.[1] ?? /BILL NO\.?\s*([A-Z]{1,4}\/\d{2}-\d{2}\/\d+)/i.exec(p)?.[1];
    if (!no || seen.has(no)) continue;
    seen.add(no);
    const dm = /Dated\s*\n?\s*(\d{1,2})[\/-](\d{1,2})[\/-](\d{2,4})/i.exec(p);
    const buyerBlock = /\nBuyer\s*\n([\s\S]{0,500})/i.exec(p)?.[1] ?? "";
    const buyer = buyerBlock.split("\n").map((l) => l.trim()).find((l) => l.length > 2) ?? null;
    const gstin = /GSTIN\/UIN:\s*([0-9A-Z]{15})/i.exec(buyerBlock)?.[1] ?? null;
    const state = /State\s*:\s*([A-Za-z ]+?)(?:,|\n|Code)/i.exec(buyerBlock)?.[1]?.trim() ?? null;
    const items = [...p.matchAll(/^\s*\d{1,2}\.\s+([A-Z][^\n]{3,140})$/gm)].map((m) => m[1].trim()).slice(0, 12);
    const tot = /Total\s+[\d.]*\s*₹\s*\n?\s*([\d,]+(?:\.\d{1,2})?)/i.exec(p);
    const taxable = /\n([\d,]+(?:\.\d{1,2})?)\s*\n\s*(?:CGST|IGST|SGST)/i.exec(p);
    const taxes = [...p.matchAll(/\b(?:CGST|SGST|IGST)\s+([\d,]+(?:\.\d{1,2})?)/g)].slice(0, 3).map((m) => money(m[1]));
    const days = /Payments?\s*\n?\s*(\d+)\s*Day/i.exec(p);
    out.push({
      no, date: dm ? isoDate(dm[1], dm[2], dm[3]) : null, buyer, gstin, state, items,
      taxable: taxable ? money(taxable[1]) : null,
      tax: taxes.length ? taxes.reduce((a, b) => a + b, 0) : null,
      total: tot ? money(tot[1]) : null,
      creditDays: days ? parseInt(days[1], 10) : null,
    });
  }
  return out;
}

export const normName = (s: string) =>
  s.toLowerCase().replace(/m\/s\.?/g, " ").replace(/&/g, " and ").replace(/\bprivate\b/g, "pvt").replace(/\blimited\b/g, "ltd")
    .replace(/[^a-z0-9]+/g, " ").replace(/\b(pvt|ltd|llp|the)\b/g, " ").replace(/\s+/g, " ").trim();

const fyOf = (d: Date) => { const y = d.getFullYear(); const s = d.getMonth() >= 3 ? y : y - 1; return `${s}-${String((s + 1) % 100).padStart(2, "0")}`; };
const kindsOf = (t: string) => {
  const k: string[] = [];
  if (/re-?\s?coat|re-?\s?cover|rubber|polyurethane|ceramic/i.test(t)) k.push("Recoating");
  if (/grind/i.test(t)) k.push("Grinding");
  if (/repair|journal|bearing|shaft/i.test(t)) k.push("Repair");
  return k.length ? k.join(" + ") : null;
};

export async function processBilling(db: PGlite, log: (s: string) => void) {
  // company lookup by normalised name and GSTIN
  const clients = (await db.query<{ id: number; name: string; gst_no: string | null }>("SELECT id, name, gst_no FROM clients")).rows;
  const byName = new Map<string, number>();
  const byGst = new Map<string, number>();
  for (const c of clients) { byName.set(normName(c.name), c.id); if (c.gst_no) byGst.set(c.gst_no.toUpperCase(), c.id); }

  const counters = new Map<string, number>();
  const nextNo = async (d: Date) => {
    const fy = fyOf(d);
    if (!counters.has(fy)) {
      counters.set(fy, (await db.query<{ n: number }>("SELECT COALESCE(max(substring(enquiry_no from '[0-9]+$')::int), 0)::int AS n FROM enquiries WHERE enquiry_no LIKE $1", [`AR/ENQ/${fy}/%`])).rows[0].n);
    }
    const n = (counters.get(fy) ?? 0) + 1;
    counters.set(fy, n);
    return `AR/ENQ/${fy}/${String(n).padStart(4, "0")}`;
  };

  const pdfs = (await db.query<{ text: string; path: string; sent_at: string; mid: string }>(`
    SELECT a.text_content AS text, a.saved_path AS path, m.sent_at::text AS sent_at, m.gmail_msg_id AS mid
    FROM email_attachments a JOIN emails m ON m.gmail_msg_id = a.email_key
    WHERE a.text_content LIKE '%Tax Invoice%' AND a.text_content LIKE '%Invoice No%'
    ORDER BY m.sent_at`)).rows;

  let invNew = 0, clientsNew = 0, enqNew = 0, linked = 0;
  for (const f of pdfs) {
    for (const inv of parseInvoices(f.text)) {
      if (!inv.total && !inv.taxable) continue;
      const have = (await db.query<{ id: number; amount: number | null }>("SELECT id, amount FROM invoices WHERE invoice_no=$1", [inv.no])).rows[0];
      if (have) {
        // already recorded: just fill in a missing amount / date
        if ((have.amount === null || have.amount === undefined) && (inv.total ?? inv.taxable)) {
          await db.query("UPDATE invoices SET amount=$2, invoice_date=COALESCE(invoice_date, $3::date) WHERE id=$1", [have.id, inv.total ?? inv.taxable, inv.date]);
        }
        continue;
      }

      // who was billed
      let clientId: number | undefined = inv.gstin ? byGst.get(inv.gstin.toUpperCase()) : undefined;
      if (!clientId && inv.buyer) clientId = byName.get(normName(inv.buyer));
      if (!clientId && inv.buyer) {
        const key = normName(inv.buyer);
        const cand = clients.find((c) => { const n = normName(c.name); return n.length > 8 && key.length > 8 && (n.startsWith(key) || key.startsWith(n)); });
        clientId = cand?.id;
      }
      if (!clientId) {
        if (!inv.buyer) continue;
        const ins = await db.query<{ id: number }>(
          "INSERT INTO clients (name, state, gst_no, customer_type, market_type, serviced_from) VALUES ($1,$2,$3,'Existing Customer','Domestic','Ahmedabad') RETURNING id",
          [inv.buyer, inv.state, inv.gstin]);
        clientId = ins.rows[0].id;
        byName.set(normName(inv.buyer), clientId);
        if (inv.gstin) byGst.set(inv.gstin.toUpperCase(), clientId);
        clientsNew++;
      } else if (inv.gstin && !byGst.has(inv.gstin.toUpperCase())) {
        await db.query("UPDATE clients SET gst_no=$2 WHERE id=$1 AND (gst_no IS NULL OR gst_no='')", [clientId, inv.gstin]);
        byGst.set(inv.gstin.toUpperCase(), clientId);
      }

      const invDate = inv.date ?? f.sent_at.slice(0, 10);
      // the enquiry this bill belongs to: the client's latest un-invoiced enquiry before the bill, else a new one
      let eq = (await db.query<{ id: number }>(
        `SELECT e.id FROM enquiries e WHERE e.client_id=$1 AND e.enquiry_date IS NOT NULL AND e.enquiry_date <= $2::date AND e.enquiry_date >= $2::date - 150
           AND e.status <> 'lost' AND NOT EXISTS (SELECT 1 FROM invoices i WHERE i.enquiry_id=e.id)
         ORDER BY e.enquiry_date DESC LIMIT 1`, [clientId, invDate])).rows[0]?.id;
      if (eq) linked++;
      if (!eq) {
        const desc = inv.items[0] ?? "Billing";
        const no = await nextNo(new Date(invDate));
        eq = (await db.query<{ id: number }>(
          `INSERT INTO enquiries (enquiry_no, client_id, enquiry_date, received_at, source, enquiry_type, jobwork_types, subject, stage, status, legacy_ref)
           VALUES ($1,$2,$3::date,$3::date,'Invoice (Credflow)',$4,$5,$6,'invoiced','won',$7) RETURNING id`,
          [no, clientId, invDate, /new\s+roll|manufactur/i.test(desc) ? "new_roll" : "jobwork", kindsOf(inv.items.join(" ")), desc.slice(0, 300), `invoice:${inv.no}`])).rows[0].id;
        enqNew++;
      }
      await db.query("INSERT INTO invoices (enquiry_id, invoice_no, invoice_date, amount, pdf_url) VALUES ($1,$2,$3::date,$4,$5)", [eq, inv.no, invDate, inv.total ?? inv.taxable, f.path]);
      await db.query("UPDATE enquiries SET stage = CASE WHEN stage IN ('paid') THEN stage ELSE 'invoiced' END, status='won' WHERE id=$1", [eq]);
      invNew++;
    }
  }
  log(`${invNew} tax invoices read (${linked} linked to an existing enquiry, ${enqNew} new billing records, ${clientsNew} new companies)`);

  // ledger statements -> what each client owes (latest statement per client wins)
  // buyer name per email, read once from that email's invoice PDF
  const buyerOf = new Map<string, string>();
  for (const r of (await db.query<{ k: string; b: string | null }>(
    `SELECT email_key AS k, substring(text_content from 'Buyer[[:space:]]+([^[:cntrl:]]+)') AS b FROM email_attachments
     WHERE filename ILIKE 'Invoice%' AND text_content LIKE '%Buyer%'`)).rows) {
    if (r.b && !buyerOf.has(r.k)) buyerOf.set(r.k, r.b.trim());
  }
  const ledgers = (await db.query<{ text: string; sent_at: string; mid: string; client_id: number | null }>(`
    SELECT a.text_content AS text, m.sent_at::text AS sent_at, m.gmail_msg_id AS mid, m.client_id
    FROM email_attachments a JOIN emails m ON m.gmail_msg_id = a.email_key
    WHERE a.filename ILIKE 'Statement_Ledger%' AND a.text_content LIKE '%Balance Due%'
    ORDER BY m.sent_at`)).rows.map((l) => ({ ...l, buyer: buyerOf.get(l.mid) ?? null }));
  let snaps = 0;
  for (const l of ledgers) {
    const bal = /Balance Due\s*₹?\s*([\d,]+(?:\.\d{1,2})?)/i.exec(l.text);
    if (!bal) continue;
    let cid: number | undefined = l.buyer ? byName.get(normName(l.buyer)) : undefined;
    if (!cid && l.client_id) cid = l.client_id;
    if (!cid) {
      const rest = l.text.slice((bal.index ?? 0) + bal[0].length, (bal.index ?? 0) + bal[0].length + 90);
      const key = normName(rest);
      cid = clients.find((c) => { const n = normName(c.name); return n.length > 8 && key.startsWith(n); })?.id;
    }
    if (!cid) continue;
    await db.query(
      `INSERT INTO receivables (client_id, as_of, balance_due, source_email) VALUES ($1,$2::date,$3,$4)
       ON CONFLICT (client_id, as_of) DO UPDATE SET balance_due = EXCLUDED.balance_due`, [cid, l.sent_at.slice(0, 10), parseFloat(bal[1].replace(/,/g, "")), l.mid]);
    snaps++;
  }
  log(`${snaps} client balance statements recorded`);
  return { invNew, clientsNew, enqNew, snaps };
}
