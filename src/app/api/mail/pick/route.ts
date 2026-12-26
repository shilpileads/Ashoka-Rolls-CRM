import { syncMail, mailState } from "@/lib/mailSync";
import { processInstructions } from "@/lib/mailLabels";
import { query } from "@/lib/db";
import { clearCache } from "@/lib/cache";

export const dynamic = "force-dynamic";
export const maxDuration = 300;

const WAIT = "Google is asking the app to wait a little. Press the button again in a few minutes.";

/** The "Pick enquiry from Gmail" button: read the new mail, then make an enquiry from every thread marked "0 Create enquiry", and say what was made. Nothing here runs unless the person presses the button. */
export async function POST() {
  const st = mailState();
  if (st.retryAt && Date.now() < st.retryAt) {
    const at = new Date(st.retryAt).toLocaleTimeString("en-IN", { timeZone: "Asia/Kolkata", hour: "2-digit", minute: "2-digit" });
    return Response.json({ error: `Google is asking the app to wait until about ${at}. Press the button again after that; trying earlier only makes the wait longer.` });
  }
  const t0 = new Date(Date.now() - 2000).toISOString();
  const s = await syncMail({ skipLabels: true });
  if (s.error && /429|Waiting for Google/.test(s.error)) return Response.json({ error: WAIT });
  if (s.error && !/already running/.test(s.error)) return Response.json({ error: s.error });
  const r = await processInstructions();
  if (r.error && / 429 /.test(r.error)) return Response.json({ error: WAIT });
  clearCache();
  const made = await query<{ company: string; subject: string | null; rolls: number; docs: number }>(
    `SELECT c.name AS company, e.subject, (SELECT count(*)::int FROM enquiry_rolls r WHERE r.enquiry_id=e.id) AS rolls, (SELECT count(*)::int FROM documents d WHERE d.enquiry_id=e.id) AS docs
       FROM enquiries e JOIN clients c ON c.id=e.client_id WHERE e.created_at >= $1::timestamptz AND e.duplicate_of IS NULL ORDER BY e.id`, [t0]);
  return Response.json({ created: made, failed: r.failed ?? 0, newMail: s.stored ?? 0, needsPermission: !!r.needsPermission });
}
