import Link from "@/components/NoPrefetchLink";
import { shownNo } from "@/lib/enqno";
import { query } from "@/lib/db";
import { PageHead, fmtDate, money } from "@/components/ui";

export default async function Approvals() {
  const rows = await query<{
    id: number; quote_no: string; revision: number; submitted_at: string | null; subtotal: number; status: string;
    enquiry_id: number; enquiry_no: string; client: string; manager: string | null; approval_note: string | null;
  }>(`SELECT q.id, q.quote_no, q.revision, q.submitted_at::text AS submitted_at, q.subtotal::float8 AS subtotal, q.status, q.approval_note,
             e.id AS enquiry_id, COALESCE(NULLIF(e.client_ref,''), left(regexp_replace(COALESCE(e.subject,''), '[ ]*[|].*$', ''), 50), 'Enquiry') AS enquiry_no, c.name AS client, u.name AS manager
      FROM quotes q JOIN enquiries e ON e.id=q.enquiry_id JOIN clients c ON c.id=e.client_id LEFT JOIN app_users u ON u.id=e.sales_manager_id
      WHERE q.status IN ('pending_approval','changes_requested','approved')
      ORDER BY (q.status='pending_approval') DESC, q.submitted_at DESC NULLS LAST`);
  const groups: [string, string, typeof rows][] = [
    ["Waiting for approval", "pending_approval", rows.filter((r) => r.status === "pending_approval")],
    ["Sent back for changes", "changes_requested", rows.filter((r) => r.status === "changes_requested")],
    ["Approved — ready to send", "approved", rows.filter((r) => r.status === "approved")],
  ];
  return (
    <>
      <PageHead title="Approvals" sub="Quotations go to the MD / Mohit with every input and formula visible before they can be sent" />
      <div className="space-y-5">
        {groups.map(([title, key, items]) => (
          <section key={key}>
            <h2 className="mb-2 text-sm font-semibold text-stone-700">{title} ({items.length})</h2>
            <div className="overflow-x-auto rounded-xl border border-stone-200 bg-white shadow-sm">
              <table className="w-full min-w-[720px] text-sm">
                <tbody>
                  {items.map((r) => (
                    <tr key={r.id} className="border-t border-stone-100 first:border-0 hover:bg-stone-50">
                      <td className="p-3"><Link className="font-medium text-red-700 hover:underline" href={key === "approved" ? `/quotes/${r.id}` : `/quotes/${r.id}/review`}>{r.quote_no}{r.revision > 0 ? ` · Rev ${r.revision}` : ""}</Link></td>
                      <td className="p-3">{r.client}<div className="text-xs text-stone-500">{shownNo(r.enquiry_no)}</div></td>
                      <td className="p-3">{r.manager ?? "—"}</td>
                      <td className="p-3">{fmtDate(r.submitted_at)}</td>
                      <td className="p-3 text-right">{money(r.subtotal)}</td>
                      <td className="p-3 text-xs text-stone-500">{r.approval_note}</td>
                    </tr>
                  ))}
                  {items.length === 0 && <tr><td className="p-4 text-stone-400">Nothing here.</td></tr>}
                </tbody>
              </table>
            </div>
          </section>
        ))}
      </div>
    </>
  );
}
