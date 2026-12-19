/** Where an enquiry is in the quotation journey (looks at the latest quotation of the enquiry only). */
const LQ = "(SELECT q.status FROM quotes q WHERE q.enquiry_id=e.id ORDER BY q.revision DESC, q.id DESC LIMIT 1)";

export const JOURNEY_SQL: Record<string, string> = {
  to_quote: `(e.status='open' AND e.stage='enquiry' AND NOT EXISTS (SELECT 1 FROM quotes q WHERE q.enquiry_id=e.id))`,
  pending_send: `(e.status='open' AND ${LQ} IN ('draft','pending_approval','changes_requested','approved'))`,
  with_manager: `(e.status='open' AND ${LQ} = 'with_manager')`,
  sent: `(${LQ} = 'sent' OR e.stage IN ('quoted','revised','po','pi','invoiced','paid'))`,
  po_awaited: `(e.status='open' AND (${LQ} = 'sent' OR e.stage IN ('quoted','revised')))`,
  po: `(e.stage IN ('po','pi','invoiced','paid'))`,
};

/** A lead's bucket: what you set by hand, else "dormant" when nothing happened in the last 12 months. `c` is the clients alias. */
export const LEAD_BUCKET_SQL = `COALESCE(c.lead_bucket, CASE WHEN COALESCE(GREATEST(
    (SELECT max(e.enquiry_date) FROM enquiries e WHERE e.client_id=c.id),
    (SELECT max(m.sent_at)::date FROM emails m WHERE m.client_id=c.id)), DATE '2000-01-01') < current_date - 365 THEN 'dormant' ELSE 'active' END)`;

export const JOURNEY_LABEL: Record<string, string> = {
  to_quote: "quotation to make",
  pending_send: "quotation pending to send",
  with_manager: "with sales manager",
  sent: "quotation sent",
  po_awaited: "PO awaited",
  po: "PO received",
};
