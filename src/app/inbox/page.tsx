import Link from "@/components/NoPrefetchLink";
import { shownNo } from "@/lib/enqno";
import { query } from "@/lib/db";
import { Card, PageHead, fmtDate } from "@/components/ui";
import IngestPanel from "@/components/IngestPanel";

export default async function Inbox({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const sp = await searchParams;
  const kind = sp.kind;
  const [stats] = await query<{ total: number; review: number; matched: number; atts: number }>(
    `SELECT count(*)::int AS total, count(*) FILTER (WHERE needs_review)::int AS review,
            count(*) FILTER (WHERE enquiry_id IS NOT NULL OR client_id IS NOT NULL)::int AS matched,
            (SELECT count(*)::int FROM email_attachments) AS atts FROM emails`);
  const kinds = await query<{ classification: string; n: number }>("SELECT COALESCE(classification,'unclassified') AS classification, count(*)::int AS n FROM emails GROUP BY 1 ORDER BY n DESC");
  const rows = await query<{
    gmail_msg_id: string; mailbox: string | null; from_addr: string | null; subject: string | null; sent_at: string | null;
    classification: string | null; reasons: string | null; client_id: number | null; client: string | null; enquiry_id: number | null; enquiry_no: string | null; matched_by: string | null;
  }>(`SELECT m.gmail_msg_id, m.mailbox, m.from_addr, m.subject, m.sent_at::text AS sent_at, m.classification, m.reasons, m.client_id, c.name AS client,
             m.enquiry_id, COALESCE(NULLIF(e.client_ref,''), left(regexp_replace(COALESCE(e.subject,''), '[ ]*[|].*$', ''), 50), 'Enquiry') AS enquiry_no, m.matched_by
      FROM emails m LEFT JOIN clients c ON c.id=m.client_id LEFT JOIN enquiries e ON e.id=m.enquiry_id
      WHERE ${kind ? "m.classification = $1" : "m.needs_review"} ORDER BY m.sent_at DESC NULLS LAST LIMIT 200`, kind ? [kind] : []);
  return (
    <>
      <PageHead title="Email inbox" sub="Every email read from the mailboxes, classified and mapped to a client / enquiry. Unclear ones wait here for review." />
      <div className="mb-4 grid grid-cols-2 gap-3 text-sm md:grid-cols-4">
        <Card title="Emails stored"><div className="text-xl font-semibold">{stats?.total ?? 0}</div></Card>
        <Card title="Mapped to client / enquiry"><div className="text-xl font-semibold">{stats?.matched ?? 0}</div></Card>
        <Card title="Attachments read"><div className="text-xl font-semibold">{stats?.atts ?? 0}</div></Card>
        <Card title="Needs review"><div className="text-xl font-semibold">{stats?.review ?? 0}</div></Card>
      </div>
      <IngestPanel />
      {kinds.length > 0 && (
        <div className="mt-4 flex flex-wrap gap-2 text-xs">
          <Link href="/inbox" className={`rounded-full px-3 py-1 ${!kind ? "bg-red-600 text-white" : "bg-white shadow-sm"}`}>Needs review</Link>
          {kinds.map((k) => (
            <Link key={k.classification} href={`/inbox?kind=${k.classification}`} className={`rounded-full px-3 py-1 ${kind === k.classification ? "bg-red-600 text-white" : "bg-white shadow-sm"}`}>
              {k.classification.replace("_", " ")} · {k.n}
            </Link>
          ))}
        </div>
      )}
      <div className="mt-3 overflow-x-auto rounded-xl border border-stone-200 bg-white shadow-sm">
        <table className="w-full min-w-[820px] text-sm">
          <tbody>
            {rows.map((r) => (
              <tr key={r.gmail_msg_id} className="border-t border-stone-100 first:border-0">
                <td className="p-3 whitespace-nowrap align-top">{fmtDate(r.sent_at)}<div className="text-xs text-stone-400">{r.mailbox}@</div></td>
                <td className="p-3 align-top"><div className="font-medium">{r.subject}</div><div className="text-xs text-stone-500">{r.from_addr}</div></td>
                <td className="p-3 align-top text-xs capitalize">{r.classification?.replace("_", " ")}<div className="text-stone-400 normal-case">{r.reasons}</div></td>
                <td className="p-3 align-top text-xs">
                  {r.client_id ? <Link className="text-red-700 hover:underline" href={`/clients/${r.client_id}`}>{r.client}</Link> : <span className="text-amber-700">no client</span>}
                  {r.enquiry_id && <div><Link className="text-stone-600 hover:underline" href={`/enquiries/${r.enquiry_id}`}>{shownNo(r.enquiry_no) || "enquiry"}</Link></div>}
                  <div className="text-stone-400">{r.matched_by}</div>
                </td>
              </tr>
            ))}
            {rows.length === 0 && <tr><td className="p-6 text-center text-stone-400">{(stats?.total ?? 0) === 0 ? "No emails read yet." : "Nothing waiting for review."}</td></tr>}
          </tbody>
        </table>
      </div>
    </>
  );
}
