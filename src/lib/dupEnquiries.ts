// Twin enquiries: two live enquiries of ONE company that carry the same RFQ / reference number are the same enquiry.
// An EMPTY twin (no mails, no files, no quotation, no order, no money, hardly any history) is folded into the other one; a twin that holds anything is only reported, a person decides.
import { query } from "./db";
import { refTokens } from "./enquiryRefs";

export interface Twin { keep: number; drop: number; company: string; token: string; dropEmpty: boolean; keepMails: number; dropMails: number; dropActs: number }

export async function findTwins(): Promise<Twin[]> {
  const rows = await query<{ id: number; client_id: number; company: string; subject: string | null; client_ref: string | null; mails: number; docs: number; orders: number; acts: number; d: string | null }>(
    `SELECT e.id, e.client_id, c.name AS company, e.subject, e.client_ref, e.enquiry_date::text AS d,
            (SELECT count(*)::int FROM emails m WHERE m.enquiry_id=e.id) AS mails,
            (SELECT count(*)::int FROM documents x WHERE x.enquiry_id=e.id) AS docs,
            ((SELECT count(*) FROM quotes q WHERE q.enquiry_id=e.id) + (SELECT count(*) FROM purchase_orders p WHERE p.enquiry_id=e.id) + (SELECT count(*) FROM proforma_invoices i WHERE i.enquiry_id=e.id)
             + (SELECT count(*) FROM invoices v WHERE v.enquiry_id=e.id) + (SELECT count(*) FROM payments y WHERE y.enquiry_id=e.id))::int AS orders,
            (SELECT count(*)::int FROM activity a WHERE a.enquiry_id=e.id) AS acts
     FROM enquiries e JOIN clients c ON c.id=e.client_id WHERE e.duplicate_of IS NULL AND NOT c.hidden AND e.enquiry_date >= current_date - 365`);
  const subs = await query<{ enquiry_id: number; s: string }>("SELECT DISTINCT enquiry_id, subject AS s FROM emails WHERE enquiry_id IS NOT NULL AND subject IS NOT NULL AND sent_at >= current_date - 400");
  const bySub = new Map<number, string[]>();
  for (const r of subs) { const a = bySub.get(r.enquiry_id) ?? []; if (a.length < 6) a.push(r.s); bySub.set(r.enquiry_id, a); }
  const byClient = new Map<number, typeof rows>();
  for (const r of rows) { const a = byClient.get(r.client_id) ?? []; a.push(r); byClient.set(r.client_id, a); }
  const out: Twin[] = [];
  const seen = new Set<string>();
  for (const list of byClient.values()) {
    if (list.length < 2) continue;
    const toks = new Map<number, string[]>(list.map((r) => [r.id, refTokens(`${r.subject ?? ""} ${r.client_ref ?? ""} ${(bySub.get(r.id) ?? []).join(" ")}`)]));
    for (let i = 0; i < list.length; i++) for (let j = i + 1; j < list.length; j++) {
      const a = list[i], b = list[j];
      const shared = (toks.get(a.id) ?? []).find((t) => (toks.get(b.id) ?? []).some((u) => u.toLowerCase() === t.toLowerCase()));
      if (!shared) continue;
      const weight = (r: typeof a) => r.mails * 10 + r.docs * 3 + r.orders * 50;
      const [keep, drop] = weight(a) > weight(b) || (weight(a) === weight(b) && a.id < b.id) ? [a, b] : [b, a];
      const key = `${keep.id}>${drop.id}`; if (seen.has(key)) continue; seen.add(key);
      out.push({ keep: keep.id, drop: drop.id, company: a.company, token: shared, dropEmpty: drop.mails === 0 && drop.docs === 0 && drop.orders === 0 && drop.acts <= 2, keepMails: keep.mails, dropMails: drop.mails, dropActs: drop.acts });
    }
  }
  return out;
}
