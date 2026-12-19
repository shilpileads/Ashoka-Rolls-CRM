import Link from "@/components/NoPrefetchLink";
import { query as rawQuery } from "@/lib/db";
import { cached } from "@/lib/cache";
const query = <T,>(sql: string) => cached("tally:" + sql.length + sql.slice(0, 120) + sql.slice(-80), 900_000, () => rawQuery<T>(sql)) as Promise<T[]>;
import { runTallyMapping, confirmSame, notSame } from "@/lib/tallyActions";
import { Card, Kpi, PageHead, SectionHead, btnCls, btnGhost, fmtDate, money } from "@/components/ui";

type SP = Promise<Record<string, string | string[] | undefined>>;

export default async function Tally({ searchParams }: { searchParams: SP }) {
  const sp = await searchParams;
  const ran = typeof sp.ran === "string" ? (JSON.parse(sp.ran) as Record<string, number>) : null;

  const [st] = await query<{ parties: number; matched: number; created: number; clients: number; not_tally: number; not_tally_enq: number; pending: number }>(`
    SELECT (SELECT count(*)::int FROM clients WHERE in_tally) AS parties,
           (SELECT count(*)::int FROM clients WHERE in_tally AND tally_match IN ('exact','auto')) AS matched,
           (SELECT count(*)::int FROM clients WHERE in_tally AND tally_match = 'created') AS created,
           (SELECT count(*)::int FROM clients) AS clients,
           (SELECT count(*)::int FROM clients c WHERE NOT in_tally AND NOT not_a_company AND EXISTS (SELECT 1 FROM enquiries e WHERE e.client_id=c.id)) AS not_tally,
           (SELECT count(*)::int FROM enquiries e JOIN clients c ON c.id=e.client_id WHERE NOT c.in_tally AND NOT c.not_a_company) AS not_tally_enq,
           (SELECT count(*)::int FROM tally_suggestions WHERE status='pending') AS pending`);

  const sugs = await query<{ id: number; score: number; tally_name: string; tally_enq: number; cand_name: string; cand_enq: number; cand_last: string | null; cand_mails: number }>(`
    SELECT s.id, s.score::float8 AS score, t.name AS tally_name,
           (SELECT count(*)::int FROM enquiries e WHERE e.client_id=t.id) AS tally_enq,
           c.name AS cand_name, (SELECT count(*)::int FROM enquiries e WHERE e.client_id=c.id) AS cand_enq,
           (SELECT max(enquiry_date)::text FROM enquiries e WHERE e.client_id=c.id) AS cand_last,
           (SELECT count(*)::int FROM emails m WHERE m.client_id=c.id) AS cand_mails
    FROM tally_suggestions s JOIN clients t ON t.id=s.tally_client_id JOIN clients c ON c.id=s.candidate_client_id
    WHERE s.status='pending' ORDER BY s.score DESC, t.name LIMIT 150`);

  const never = await query<{ id: number; name: string; location: string | null; enq: number; last_enq: string | null; first_enq: string | null; quoted: number; quotes: number; mails: number; contact: string | null }>(`
    SELECT c.id, c.name, c.serviced_from AS location, count(e.id)::int AS enq, max(e.enquiry_date)::text AS last_enq, min(e.enquiry_date)::text AS first_enq,
           COALESCE(sum((SELECT sum(l.qty*l.unit_price) FROM quote_lines l JOIN quotes q ON q.id=l.quote_id
                         WHERE q.enquiry_id=e.id AND q.revision=(SELECT max(revision) FROM quotes WHERE enquiry_id=e.id))),0)::float8 AS quoted,
           (SELECT count(*)::int FROM quotes q JOIN enquiries e2 ON e2.id=q.enquiry_id WHERE e2.client_id=c.id) AS quotes,
           (SELECT count(*)::int FROM emails m WHERE m.client_id=c.id) AS mails,
           (SELECT COALESCE(ct.name,'') || CASE WHEN ct.email IS NOT NULL THEN ' <' || ct.email || '>' ELSE '' END FROM contacts ct WHERE ct.client_id=c.id ORDER BY ct.is_primary DESC, ct.id LIMIT 1) AS contact
    FROM clients c JOIN enquiries e ON e.client_id=c.id
    WHERE NOT c.in_tally AND NOT c.hidden AND NOT c.not_a_company
    GROUP BY c.id ORDER BY enq DESC, quoted DESC LIMIT 100`);

  return (
    <>
      <PageHead
        title="Tally mapping"
        sub="Your Tally debtor list matched to the companies found in emails. Companies enquired but never billed are the ones not in Tally."
        right={<form action={runTallyMapping}><button className={btnCls}>Run / refresh mapping</button></form>}
      />
      {ran && (
        <Card className="mb-4">
          <div className="text-sm font-semibold">Mapping finished</div>
          <div className="mt-1 text-sm text-stone-600">
            {ran.parties} Tally parties · {ran.exact} matched exactly · {ran.strong} matched by close name · {ran.created} not in the app yet and added from Tally ·{" "}
            {ran.merged ? `${ran.merged} duplicate companies merged (same name, different spelling) · ` : ""}{ran.suggestions} possible matches to confirm{ran.alreadyLinked ? ` · ${ran.alreadyLinked} already linked earlier` : ""}
          </div>
        </Card>
      )}

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-5">
        <Kpi label="In Tally" value={st?.parties ?? 0} hint="companies from your Tally list" />
        <Kpi label="Matched to email names" value={st?.matched ?? 0} hint="same company, name differs or equal" />
        <Kpi label="Only in Tally" value={st?.created ?? 0} hint="no enquiry email found yet" />
        <Kpi label="To confirm" value={st?.pending ?? 0} tone={(st?.pending ?? 0) > 0 ? "text-red-600" : ""} hint="possible same company" />
        <Kpi label="Enquired, never in Tally" value={st?.not_tally ?? 0} hint={`${st?.not_tally_enq ?? 0} enquiries`} href="#never" />
      </div>

      {(st?.parties ?? 0) === 0 && (
        <Card className="mt-4">
          <p className="text-sm text-stone-600">Press <b>Run / refresh mapping</b> to load the four Tally lists (Ahmedabad and Ghaziabad, local and export) from <code>C:\AshokaRolls\data\tally</code>.</p>
        </Card>
      )}

      {sugs.length > 0 && (
        <>
          <SectionHead title="Confirm possible matches" hint="Is the email company the same business as the Tally party?" />
          <div className="overflow-x-auto rounded-xl border border-stone-300 bg-white shadow-sm">
            <table className="w-full min-w-[820px] text-sm">
              <thead className="bg-stone-50 text-left text-xs uppercase tracking-wide text-stone-500">
                <tr><th className="p-3">In Tally as</th><th className="p-3">Found in emails as</th><th className="p-3">Activity</th><th className="p-3">Match</th><th className="p-3" /></tr>
              </thead>
              <tbody>
                {sugs.map((s) => (
                  <tr key={s.id} className="border-t border-stone-100">
                    <td className="p-3 font-medium">{s.tally_name}</td>
                    <td className="p-3">{s.cand_name}</td>
                    <td className="p-3 text-xs text-stone-500">{s.cand_enq} enquiries · {s.cand_mails} emails{s.cand_last ? ` · last ${fmtDate(s.cand_last)}` : ""}</td>
                    <td className="p-3 text-xs">{Math.round(s.score * 100)}%</td>
                    <td className="whitespace-nowrap p-3">
                      <form action={confirmSame} className="inline"><input type="hidden" name="id" value={s.id} /><button className={btnCls}>Same company</button></form>
                      <form action={notSame} className="ml-2 inline"><input type="hidden" name="id" value={s.id} /><button className={btnGhost}>Different</button></form>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}

      <div id="never" />
      <SectionHead title="Enquired but never in Tally" hint="companies with enquiries or quotes that never became a billed customer" />
      <div className="mb-2 flex items-center justify-between">
        <span className="text-sm text-stone-500">{never.length}{never.length === 100 ? "+" : ""} companies, most enquiries first</span>
        <a href="/api/export?what=nottally" className={btnGhost}>Download Excel</a>
      </div>
      <div className="overflow-x-auto rounded-xl border border-stone-300 bg-white shadow-sm">
        <table className="w-full min-w-[900px] text-sm">
          <thead className="bg-stone-50 text-left text-xs uppercase tracking-wide text-stone-500">
            <tr><th className="p-3">Company</th><th className="p-3">Contact</th><th className="p-3 text-right">Enquiries</th><th className="p-3 text-right">Quotes</th><th className="p-3 text-right">Quoted</th><th className="p-3">First</th><th className="p-3">Last</th><th className="p-3 text-right">Emails</th></tr>
          </thead>
          <tbody>
            {never.map((r) => (
              <tr key={r.id} className="border-t border-stone-100 hover:bg-stone-50">
                <td className="p-3"><Link className="font-medium text-red-700 hover:underline" href={`/clients/${r.id}`}>{r.name}</Link>{r.location && <div className="text-xs text-stone-400">{r.location}</div>}</td>
                <td className="max-w-[16rem] truncate p-3 text-xs text-stone-600" title={r.contact ?? ""}>{r.contact ?? "—"}</td>
                <td className="p-3 text-right font-medium"><Link className="hover:text-red-700" href={`/enquiries?client=${r.id}`}>{r.enq}</Link></td>
                <td className="p-3 text-right">{r.quotes}</td>
                <td className="whitespace-nowrap p-3 text-right">{money(r.quoted)}</td>
                <td className="whitespace-nowrap p-3">{r.first_enq ? fmtDate(r.first_enq) : "—"}</td>
                <td className="whitespace-nowrap p-3">{r.last_enq ? fmtDate(r.last_enq) : "—"}</td>
                <td className="p-3 text-right">{r.mails}</td>
              </tr>
            ))}
            {never.length === 0 && <tr><td colSpan={8} className="p-8 text-center text-stone-400">Run the mapping to see these.</td></tr>}
          </tbody>
        </table>
      </div>
    </>
  );
}
