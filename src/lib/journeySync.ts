import { one, run } from "./db";

/** Keeps an enquiry's journey flags in step with its real records, so every list, tile and tracker row agrees after any action.
 *  Only moves between "to quote / with manager / quoted / revised"; a PO, a loss or a hold set by hand is never touched. */
export async function syncEnquiry(enquiryId: number): Promise<void> {
  const e = await one<{ stage: string; status: string }>("SELECT stage, status FROM enquiries WHERE id=$1", [enquiryId]);
  if (!e || e.status !== "open" || !["enquiry", "quoted", "revised"].includes(e.stage)) return;
  const q = await one<{ status: string; sent_at: string | null; handed_at: string | null; mgr_shared_at: string | null; revision: number }>(
    "SELECT status, sent_at::text AS sent_at, handed_at::text AS handed_at, mgr_shared_at::text AS mgr_shared_at, revision FROM quotes WHERE enquiry_id=$1 AND NOT is_test ORDER BY revision DESC, id DESC LIMIT 1", [enquiryId]);
  if (!q) return;
  const sent = !!q.sent_at || q.status === "sent";
  const withMgr = !sent && !!(q.handed_at || q.mgr_shared_at || q.status === "with_manager");
  const stage = sent ? (q.revision > 0 ? "revised" : "quoted") : "enquiry";
  await run("UPDATE enquiries SET stage=$2, with_mgr=$3 WHERE id=$1 AND (stage<>$2 OR with_mgr<>$3)", [enquiryId, stage, withMgr]);
}
