import { run } from "./db";

/** The date the enquiry was handed to its sales manager, if one was typed in the form; otherwise the app stamps today when the manager is set. */
export async function applyAssignedDate(enquiryId: number, f: FormData) {
  const d = String(f.get("assigned_date") ?? "").trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(d)) await run("UPDATE enquiries SET assigned_at=$2::date WHERE id=$1 AND sales_manager_id IS NOT NULL", [enquiryId, d]);
}
