import { query } from "./db";
import { cached } from "./cache";

/** The "Enquiry check-up": finds real enquiries (not the one-invoice records Tally created) that do not make sense, and says why. */
export const FLAGS: Record<string, { label: string; advice: string; sev: number }> = {
  empty: { label: "Nothing on it", advice: "No roller, paper, mail or subject. Bin it.", sev: 1 },
  notenq: { label: "Mails are not enquiry mails", advice: "Its mails are payment, bill or internal mails. Probably not an enquiry: bin it or move the mail.", sev: 2 },
  nodetail: { label: "No roller, paper or mail", advice: "Nothing to show what it was. Bin it or ask the manager.", sev: 3 },
  mailnoroller: { label: "Has mail but no roller details", advice: "Read the mail and fill the roller list (Edit), or bin it if it is not an enquiry.", sev: 4 },
  quotednoquote: { label: "Stage says quoted, no quotation recorded", advice: "Upload the quotation, or put the stage back to Quotation due.", sev: 5 },
  refile: { label: "Quotation recorded, its mail is filed as another type", advice: "Refile the mail below as a quotation mail.", sev: 6 },
  quotenomail: { label: "Quotation, but no mail linked", advice: "Link the mail that sent it, or leave if it was sent outside email.", sev: 7 },
  nosize: { label: "Roller has no size or drawing", advice: "Add size or drawing, or ask the client.", sev: 8 },
  stale: { label: "Open, nothing for over a year", advice: "Mark Lost (No response from client), or Dormant.", sev: 9 },
  wontnopaper: { label: "Marked won, no PO, PI or invoice", advice: "Find the order paper, or re-open it.", sev: 10 },
  nocontact: { label: "Company has no contact person", advice: "Add the contact from the mail (company page).", sev: 11 },
  worktype: { label: "Work type may be wrong", advice: "Check New roll vs Job work (Edit).", sev: 12 },
  nodate: { label: "No enquiry date", advice: "Set the date (Edit).", sev: 13 },
  jr_order: { label: "Journey dates in the wrong order", advice: "A quotation, PO, invoice or payment is dated before the step it should follow. Check the dates on the papers.", sev: 14 },
  jr_stage: { label: "Stage does not match the papers", advice: "The stage says PO / PI / invoiced / paid but that paper is not recorded. Upload the paper or correct the stage.", sev: 15 },
  jr_lost: { label: "Marked lost but has an order or invoice", advice: "Re-open it, or check the papers belong to another enquiry.", sev: 16 },
  jr_repeat: { label: "Possible repeat of another enquiry", advice: "Same company, date and subject as another enquiry. Merge or bin one.", sev: 17 },
};
export const REAL = "e.source NOT IN ('Tally','Invoice (Credflow)')";

interface Row { real: boolean; order_bad: boolean; stage_bad: boolean; lost_papers: boolean; repeat: boolean; id: number; d: string | null; open: boolean; lost: boolean; won: boolean; stage: string; type: string; subject: string | null; remarks: string | null; contacts: number; rolls_typed: number; rolls_sized: number; docs: number; quotes: number; pos: number; pis: number; invs: number; mails: number; m_quote: number; m_other_att: number; m_enqish: number; last_mail: string | null }

const COLS = `(e.source NOT IN ('Tally','Invoice (Credflow)')) AS real,
  (EXISTS (SELECT 1 FROM quotes x WHERE x.enquiry_id=e.id AND x.is_test IS NOT TRUE AND e.enquiry_date IS NOT NULL AND x.quote_date < e.enquiry_date - 7)
    OR EXISTS (SELECT 1 FROM purchase_orders p WHERE p.enquiry_id=e.id AND p.po_date < (SELECT min(quote_date) FROM quotes x WHERE x.enquiry_id=e.id AND x.is_test IS NOT TRUE) - 7)
    OR EXISTS (SELECT 1 FROM invoices i JOIN purchase_orders p ON p.enquiry_id=i.enquiry_id WHERE i.enquiry_id=e.id AND p.po_date IS NOT NULL AND i.invoice_date < p.po_date - 7)) AS order_bad,
  ((e.stage IN ('paid','invoiced') AND NOT EXISTS (SELECT 1 FROM invoices i WHERE i.enquiry_id=e.id)) OR (e.stage='po' AND NOT EXISTS (SELECT 1 FROM purchase_orders p WHERE p.enquiry_id=e.id)) OR (e.stage='pi' AND NOT EXISTS (SELECT 1 FROM proforma_invoices p WHERE p.enquiry_id=e.id))) AS stage_bad,
  (e.status='lost' AND (EXISTS (SELECT 1 FROM purchase_orders p WHERE p.enquiry_id=e.id) OR EXISTS (SELECT 1 FROM invoices i WHERE i.enquiry_id=e.id))) AS lost_papers,
  (e.source NOT IN ('Tally','Invoice (Credflow)') AND e.subject IS NOT NULL AND EXISTS (SELECT 1 FROM enquiries e2 WHERE e2.client_id=e.client_id AND e2.id<>e.id AND e2.duplicate_of IS NULL AND e2.binned_at IS NULL AND e2.enquiry_date=e.enquiry_date AND e2.subject=e.subject)) AS repeat,
  e.id, e.enquiry_date::text AS d, (e.status='open') AS open, (e.status='lost') AS lost, (e.status='won') AS won, e.stage, e.enquiry_type AS type, e.subject, e.remarks,
  (SELECT count(*) FROM contacts k WHERE k.client_id=c.id)::int AS contacts,
  (SELECT count(*) FROM enquiry_rolls r WHERE r.enquiry_id=e.id AND coalesce(r.roll_type,'')<>'')::int AS rolls_typed,
  (SELECT count(*) FROM enquiry_rolls r WHERE r.enquiry_id=e.id AND (r.dia IS NOT NULL OR r.fl IS NOT NULL OR coalesce(r.drawing_no,'')<>'' OR coalesce(r.other_spec,'')<>''))::int AS rolls_sized,
  (SELECT count(*) FROM documents d WHERE d.enquiry_id=e.id)::int AS docs,
  (SELECT count(*) FROM quotes q WHERE q.enquiry_id=e.id AND q.is_test IS NOT TRUE)::int AS quotes,
  (SELECT count(*) FROM purchase_orders p WHERE p.enquiry_id=e.id)::int AS pos,
  (SELECT count(*) FROM proforma_invoices p WHERE p.enquiry_id=e.id)::int AS pis,
  (SELECT count(*) FROM invoices i WHERE i.enquiry_id=e.id)::int AS invs,
  (SELECT count(*) FROM emails m WHERE m.enquiry_id=e.id)::int AS mails,
  (SELECT count(*) FROM emails m WHERE m.enquiry_id=e.id AND lower(m.classification) IN ('quotation','revised_quotation'))::int AS m_quote,
  (SELECT count(*) FROM emails m WHERE m.enquiry_id=e.id AND m.direction='out' AND m.has_attachments AND lower(m.classification) NOT IN ('quotation','revised_quotation','po','pi','invoice','invoice_issued','payment','payment_reminder'))::int AS m_other_att,
  (SELECT count(*) FROM emails m WHERE m.enquiry_id=e.id AND lower(m.classification) IN ('enquiry','followup','quotation','revised_quotation','revision_request','po','pi','regret'))::int AS m_enqish,
  (SELECT max(m.sent_at)::text FROM emails m WHERE m.enquiry_id=e.id) AS last_mail`;

export function flagsOf(r: Row): string[] {
  const out: string[] = [];
  if (r.order_bad) out.push("jr_order"); if (r.stage_bad) out.push("jr_stage"); if (r.lost_papers) out.push("jr_lost"); if (r.repeat) out.push("jr_repeat");
  if (!r.real) return out; const money = r.quotes + r.pos + r.pis + r.invs;
  const age = r.d ? (Date.now() - new Date(r.d).getTime()) / 86400000 : 9999;
  const last = r.last_mail ? (Date.now() - new Date(r.last_mail).getTime()) / 86400000 : age;
  const hasSub = (r.subject ?? "").trim().length > 3 || (r.remarks ?? "").trim().length > 3;
  if (r.open && !money && !r.docs && !r.mails && !r.rolls_typed && !hasSub) out.push("empty");
  else if (r.open && !money && !r.docs && !r.rolls_typed && !r.mails) out.push("nodetail");
  if (r.open && !money && r.mails && !r.m_enqish && !r.rolls_typed) out.push("notenq");
  else if (r.open && !money && r.mails && !r.rolls_typed) out.push("mailnoroller");
  if (r.open && r.rolls_typed && !r.rolls_sized && !r.docs && !money) out.push("nosize");
  if (r.open && ["quoted", "revised"].includes(r.stage) && !r.quotes) out.push("quotednoquote");
  if (r.quotes && !r.m_quote && r.m_other_att) out.push("refile");
  if (r.open && r.quotes && !r.mails) out.push("quotenomail");
  if (r.open && ["enquiry", "quoted", "revised"].includes(r.stage) && last > 365) out.push("stale");
  if (r.won && !r.pos && !r.invs && !r.pis) out.push("wontnopaper");
  if (!r.contacts) out.push("nocontact");
  if (r.type === "jobwork" && r.open && r.rolls_typed === 0 && r.mails) out.push("worktype");
  if (!r.d) out.push("nodate");
  return out;
}

export interface QItem { id: number; flags: string[]; company: string; d: string | null }
/** The waiting list: real enquiries not yet ticked Reviewed that have at least one flag. Open ones first, newest first. */
export async function queue(): Promise<QItem[]> {
  return cached("checkup:queue", 10 * 60_000, async () => {
    const rows = await query<Row & { company: string }>(`SELECT ${COLS}, c.name AS company FROM enquiries e JOIN clients c ON c.id=e.client_id
      WHERE e.duplicate_of IS NULL AND e.binned_at IS NULL AND NOT c.hidden AND NOT c.not_a_company AND e.reviewed_at IS NULL`);
    const items: QItem[] = [];
    for (const r of rows) { const f = flagsOf(r); if (f.length) items.push({ id: r.id, flags: f, company: r.company, d: r.d }); }
    items.sort((a, b) => Math.min(...a.flags.map((x) => FLAGS[x].sev)) - Math.min(...b.flags.map((x) => FLAGS[x].sev)) || (b.d ?? "").localeCompare(a.d ?? "") || a.id - b.id);
    return items;
  });
}
