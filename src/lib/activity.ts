import { LEAD_BUCKET_SQL } from "./journey";

/** An existing client (in Tally) is ACTIVE when it was invoiced in the last 12 months, or it has an enquiry that is still open and not parked as dormant.
 *  Anything else is DORMANT. (Leads keep their own active / dormant / lost buckets.) */
export const clientActiveSql = (a = "c") =>
  `(EXISTS (SELECT 1 FROM invoices ai JOIN enquiries ae ON ae.id=ai.enquiry_id WHERE ae.client_id=${a}.id AND ae.duplicate_of IS NULL AND ai.invoice_date >= current_date - 365)
    OR EXISTS (SELECT 1 FROM enquiries ao WHERE ao.client_id=${a}.id AND ao.duplicate_of IS NULL AND ao.status='open' AND NOT COALESCE(ao.dormant,false)))`;

/** Active, for any company: an existing client by the rule above, a lead by its own bucket. */
export const activeCond = (a = "c") => `(CASE WHEN ${a}.in_tally THEN ${clientActiveSql(a)} ELSE (${LEAD_BUCKET_SQL} = 'active') END)`;
/** Dormant, for any company (a lost lead is neither). */
export const dormantCond = (a = "c") => `(CASE WHEN ${a}.in_tally THEN NOT ${clientActiveSql(a)} ELSE (${LEAD_BUCKET_SQL} = 'dormant') END)`;
