import Link from "@/components/NoPrefetchLink";
import { query } from "@/lib/db";
import { ensureMatchTables } from "@/lib/matching";
import { confirmSuggestion, rejectSubject } from "@/lib/matchActions";
import { Card, PageHead } from "@/components/ui";

export const dynamic = "force-dynamic";

const KIND: Record<string, string> = { invoice: "Tax invoice", po: "Purchase order" };

/** Records the app could not place with certainty: pick the right enquiry, or say none of them. */
export default async function MatchReview() {
  await ensureMatchTables();
  const rows = await query<{ id: number; kind: string; subject_id: number; subject_label: string; candidate_id: number; candidate_label: string; reason: string }>(
    "SELECT id, kind, subject_id, subject_label, candidate_id, candidate_label, reason FROM match_suggestions WHERE status='pending' ORDER BY kind, subject_id, id LIMIT 600");
  const groups = new Map<string, typeof rows>();
  for (const r of rows) { const k = `${r.kind}:${r.subject_id}`; (groups.get(k) ?? groups.set(k, []).get(k)!).push(r); }
  const log = await query<{ kind: string; n: number }>("SELECT kind, count(*)::int n FROM match_log GROUP BY 1");
  return (
    <>
      <PageHead title="To confirm" sub="Invoices and orders the app could not place with certainty. Pick the right enquiry, or say none of them." />
      <div className="mb-3 text-[13px] text-stone-600">Already matched by the app and recorded: {log.map((l) => `${l.n} ${KIND[l.kind]?.toLowerCase() ?? l.kind}s`).join(" · ") || "nothing yet"}.</div>
      {groups.size === 0 && <p className="text-sm text-stone-600">Nothing waiting. <Link href="/" className="underline">Back to the tracker</Link></p>}
      <div className="space-y-2">
        {[...groups.values()].map((g) => (
          <Card key={`${g[0].kind}${g[0].subject_id}`} title={`${KIND[g[0].kind] ?? g[0].kind}: ${g[0].subject_label}`}>
            <ul className="divide-y divide-stone-100 text-[13px]">
              {g.map((c) => (
                <li key={c.id} className="flex items-center gap-3 py-1.5">
                  <Link href={`/enquiries/${c.candidate_id}`} className="font-medium hover:text-red-700">{c.candidate_label}</Link>
                  <form action={async () => { "use server"; await confirmSuggestion(c.id); }} className="ml-auto"><button className="rounded-md bg-stone-900 px-3 py-1 text-[12px] font-semibold text-white hover:bg-stone-700">This one</button></form>
                </li>
              ))}
            </ul>
            <form action={async () => { "use server"; await rejectSubject(g[0].kind, g[0].subject_id); }} className="mt-1"><button className="text-[12px] text-stone-500 underline hover:text-red-700">None of these</button></form>
          </Card>
        ))}
      </div>
    </>
  );
}
