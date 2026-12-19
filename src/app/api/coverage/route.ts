import { query } from "@/lib/db";

export const dynamic = "force-dynamic";

// How completely the mailbox has been understood and filed. Read-only.
export async function GET() {
  const one = async <T,>(sql: string) => (await query<T>(sql))[0];
  const emails = await one<Record<string, number>>(`
    SELECT count(*)::int AS total,
           count(*) FILTER (WHERE direction='out')::int AS sent,
           count(*) FILTER (WHERE direction='in')::int AS received,
           count(*) FILTER (WHERE client_id IS NOT NULL)::int AS with_client,
           count(*) FILTER (WHERE enquiry_id IS NOT NULL)::int AS with_enquiry,
           count(*) FILTER (WHERE has_attachments)::int AS with_attachments,
           count(*) FILTER (WHERE needs_review)::int AS needs_review,
           count(*) FILTER (WHERE source_file IS NOT NULL)::int AS from_mailbox
    FROM emails`);
  const byClass = await query<{ classification: string; n: number; mapped: number }>(`
    SELECT COALESCE(classification,'unclassified') AS classification, count(*)::int AS n,
           count(*) FILTER (WHERE client_id IS NOT NULL OR enquiry_id IS NOT NULL)::int AS mapped
    FROM emails GROUP BY 1 ORDER BY n DESC`);
  const att = await one<Record<string, number>>(`
    SELECT count(*)::int AS total,
           count(*) FILTER (WHERE length(COALESCE(text_content,'')) > 30)::int AS text_read,
           count(*) FILTER (WHERE length(COALESCE(text_content,'')) <= 30 AND (mime ILIKE 'image/%' OR mime ILIKE '%pdf%'))::int AS image_or_scanned,
           count(DISTINCT sha1)::int AS unique_files
    FROM email_attachments`);
  const docs = await one<Record<string, number>>(`
    SELECT count(*)::int AS total, count(*) FILTER (WHERE enquiry_id IS NOT NULL)::int AS on_enquiry,
           count(*) FILTER (WHERE enquiry_id IS NULL AND client_id IS NOT NULL)::int AS on_client_only FROM documents`);
  const docKinds = await query<{ kind: string; n: number }>("SELECT kind, count(*)::int AS n FROM documents GROUP BY 1 ORDER BY 2 DESC");
  // document types the system has no dedicated place for yet, found by filename / text
  const extra = await query<{ what: string; n: number; linked: number }>(`
    WITH a AS (
      SELECT a.id, a.filename, left(COALESCE(a.text_content,''), 1500) AS t,
             (m.client_id IS NOT NULL OR m.enquiry_id IS NOT NULL) AS linked
      FROM email_attachments a JOIN emails m ON m.gmail_msg_id = a.email_key)
    SELECT 'delivery challan / DC' AS what, count(*)::int AS n, count(*) FILTER (WHERE linked)::int AS linked FROM a WHERE filename ~* 'challan|\\mdc\\M|delivery' OR t ~* 'delivery challan'
    UNION ALL SELECT 'job card / job order / work order', count(*)::int, count(*) FILTER (WHERE linked)::int FROM a WHERE filename ~* 'job ?card|job ?order|work ?order|\\mjo\\M' OR t ~* 'job card|job order|work order'
    UNION ALL SELECT 'drawing / sketch', count(*)::int, count(*) FILTER (WHERE linked)::int FROM a WHERE filename ~* 'draw|dwg|dxf|sketch'
    UNION ALL SELECT 'test / inspection certificate', count(*)::int, count(*) FILTER (WHERE linked)::int FROM a WHERE filename ~* 'certificate|tc\\M|test report|inspection|\\mut\\M'
    UNION ALL SELECT 'purchase order (inbound)', count(*)::int, count(*) FILTER (WHERE linked)::int FROM a WHERE filename ~* '\\mpo\\M|purchase order'`);
  const biz = await one<Record<string, number>>(`
    SELECT (SELECT count(*)::int FROM clients) AS clients,
           (SELECT count(*)::int FROM clients WHERE in_tally) AS clients_in_tally,
           (SELECT count(*)::int FROM clients c WHERE EXISTS (SELECT 1 FROM emails m WHERE m.client_id=c.id)) AS clients_with_emails,
           (SELECT count(*)::int FROM clients c WHERE EXISTS (SELECT 1 FROM enquiries e WHERE e.client_id=c.id)) AS clients_with_enquiries,
           (SELECT count(*)::int FROM contacts) AS contacts,
           (SELECT count(*)::int FROM enquiries) AS enquiries,
           (SELECT count(*)::int FROM enquiries e WHERE EXISTS (SELECT 1 FROM emails m WHERE m.enquiry_id=e.id)) AS enquiries_with_emails,
           (SELECT count(*)::int FROM enquiries WHERE legacy_ref LIKE 'master:%') AS enquiries_from_master_sheet,
           (SELECT count(*)::int FROM enquiries WHERE legacy_ref LIKE 'thread:%') AS enquiries_from_email_threads,
           (SELECT count(*)::int FROM enquiries WHERE legacy_ref LIKE 'invoice:%') AS enquiries_from_invoices,
           (SELECT count(*)::int FROM quotes) AS quotes,
           (SELECT count(*)::int FROM quotes WHERE revision > 0) AS revised_quotes,
           (SELECT count(*)::int FROM quotes WHERE subtotal > 0) AS quotes_with_value,
           (SELECT count(*)::int FROM purchase_orders) AS pos,
           (SELECT count(*)::int FROM proforma_invoices) AS pis,
           (SELECT count(*)::int FROM invoices) AS invoices,
           (SELECT count(*)::int FROM invoices WHERE amount IS NOT NULL) AS invoices_with_amount,
           (SELECT count(*)::int FROM tally_suggestions WHERE status='pending') AS tally_to_confirm`);
  const mailboxes = await query<{ mailbox: string | null; n: number }>("SELECT mailbox, count(*)::int AS n FROM emails GROUP BY 1 ORDER BY 2 DESC");
  const span = await one<{ first: string; last: string }>("SELECT min(sent_at)::date::text AS first, max(sent_at)::date::text AS last FROM emails");
  return Response.json({ emails, byClass, att, docs, docKinds, extra, biz, mailboxes, span });
}
