import { run } from "./db";

const ORDER = "ARRAY['enquiry','quoted','revised','po','pi','invoiced','paid']";

/** Keeps every enquiry's stored status in step with its real records. Forward only: a sent quotation, a PO, a proforma or an invoice
 *  moves an enquiry on, never back; lost and dormant ones are left alone. Safe to run again and again. */
export async function reconcileAll(): Promise<void> {
  // once a quotation has gone to the client it is no longer "with the manager"
  await run(`UPDATE enquiries e SET with_mgr=false WHERE with_mgr AND EXISTS (SELECT 1 FROM quotes q WHERE q.enquiry_id=e.id AND NOT q.is_test AND (q.sent_at IS NOT NULL OR q.status='sent'))`);
  // an order or a bill exists: the enquiry is won
  await run(`UPDATE enquiries e SET status='won' WHERE status='open' AND NOT dormant AND (EXISTS (SELECT 1 FROM purchase_orders x WHERE x.enquiry_id=e.id) OR EXISTS (SELECT 1 FROM proforma_invoices x WHERE x.enquiry_id=e.id) OR EXISTS (SELECT 1 FROM invoices x WHERE x.enquiry_id=e.id) OR EXISTS (SELECT 1 FROM payments x WHERE x.enquiry_id=e.id))`);
  // the stage moves forward to what the records prove
  await run(`UPDATE enquiries e SET stage=p.proven FROM (
      SELECT e2.id, CASE WHEN EXISTS (SELECT 1 FROM invoices x WHERE x.enquiry_id=e2.id) THEN 'invoiced'
                         WHEN EXISTS (SELECT 1 FROM payments x WHERE x.enquiry_id=e2.id GROUP BY x.enquiry_id HAVING (bool_or(COALESCE(x.mode,'') <> 'Advance') OR sum(x.amount) >= COALESCE((SELECT max(z.amount) FROM proforma_invoices z WHERE z.enquiry_id=x.enquiry_id),0) - 1)) THEN 'paid'
                         WHEN EXISTS (SELECT 1 FROM proforma_invoices x WHERE x.enquiry_id=e2.id) THEN 'pi'
                         WHEN EXISTS (SELECT 1 FROM purchase_orders x WHERE x.enquiry_id=e2.id) THEN 'po'
                         WHEN EXISTS (SELECT 1 FROM quotes q WHERE q.enquiry_id=e2.id AND NOT q.is_test AND (q.sent_at IS NOT NULL OR q.status='sent') AND q.revision>0) THEN 'revised'
                         WHEN EXISTS (SELECT 1 FROM quotes q WHERE q.enquiry_id=e2.id AND NOT q.is_test AND (q.sent_at IS NOT NULL OR q.status='sent')) THEN 'quoted' END AS proven
      FROM enquiries e2) p
    WHERE p.id=e.id AND p.proven IS NOT NULL AND e.status<>'lost' AND NOT e.dormant AND array_position(${ORDER}, p.proven) > COALESCE(array_position(${ORDER}, e.stage), 0)`);
}
