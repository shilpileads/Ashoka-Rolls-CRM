import Link from "@/components/NoPrefetchLink";
import { query } from "@/lib/db";
import { PageHead, SectionHead, btnCls, btnGhost, inputCls } from "@/components/ui";
import { assignCompany, confirmSame, hideNonCompany, keepAsLead, notSame } from "@/lib/tallyActions";
import { clientStats } from "@/lib/data";

export const dynamic = "force-dynamic";

export default async function Sort() {
  const st = await clientStats({});
  const sugs = await query<{ id: number; score: number; tally_name: string; tally_loc: string | null; cand_id: number; cand_name: string; cand_enq: number; cand_mails: number; cand_last: string | null }>(`
    SELECT s.id, s.score::float8 AS score, t.name AS tally_name, t.serviced_from AS tally_loc, c.id AS cand_id, c.name AS cand_name,
           (SELECT count(*)::int FROM enquiries e WHERE e.client_id=c.id) AS cand_enq,
           (SELECT count(*)::int FROM emails m WHERE m.client_id=c.id) AS cand_mails,
           (SELECT max(enquiry_date)::text FROM enquiries e WHERE e.client_id=c.id) AS cand_last
    FROM tally_suggestions s JOIN clients t ON t.id=s.tally_client_id JOIN clients c ON c.id=s.candidate_client_id
    WHERE s.status='pending' AND NOT c.in_tally AND NOT c.hidden ORDER BY s.score DESC, c.name`);
  const names = await query<{ id: number; name: string; enq: number; mails: number; contact: string | null; pos: number; invs: number; quotes: number }>(`
    SELECT c.id, c.name,
           (SELECT count(*)::int FROM enquiries e WHERE e.client_id=c.id) AS enq,
           (SELECT count(*)::int FROM emails m WHERE m.client_id=c.id) AS mails,
           (SELECT COALESCE(ct.name,'') || CASE WHEN ct.email IS NOT NULL THEN ' <' || ct.email || '>' ELSE '' END FROM contacts ct WHERE ct.client_id=c.id ORDER BY ct.is_primary DESC, ct.id LIMIT 1) AS contact,
           (SELECT count(*)::int FROM purchase_orders x JOIN enquiries e ON e.id=x.enquiry_id WHERE e.client_id=c.id) AS pos,
           (SELECT count(*)::int FROM invoices x JOIN enquiries e ON e.id=x.enquiry_id WHERE e.client_id=c.id) AS invs,
           (SELECT count(*)::int FROM quotes x JOIN enquiries e ON e.id=x.enquiry_id WHERE e.client_id=c.id) AS quotes
    FROM clients c WHERE c.not_a_company AND NOT c.in_tally AND NOT c.hidden ORDER BY enq DESC, c.name`);
  const picker = await query<{ name: string }>("SELECT name FROM clients WHERE NOT hidden AND NOT not_a_company ORDER BY name");
  const back = "/clients/sort";

  return (
    <>
      <PageHead title="Sort the unclear ones"
        sub={`${st.tally} in Tally (converted) · ${st.new} leads (not converted) · ${sugs.length + names.length} still to decide`}
        right={<Link href="/clients" className={btnGhost}>← Clients</Link>} />

      <div className="mb-4 rounded-xl border border-stone-200 bg-white p-3 text-sm text-stone-600">
        Every company ends up in one of two buckets: <b className="text-emerald-700">In Tally</b> (converted — billed customer) or{" "}
        <b className="text-red-700">Lead</b> (enquired, never billed). Whatever is listed below is not certain yet — one click each.
      </div>

      <div id="match" />
      <SectionHead title={`Same company as a Tally party? (${sugs.length})`} hint="the name in your emails is close to a Tally name" />
      <div className="overflow-x-auto rounded-xl border border-stone-300 bg-white shadow-sm">
        <table className="w-full min-w-[820px] text-sm">
          <thead className="bg-stone-50 text-left text-xs uppercase tracking-wide text-stone-500">
            <tr><th className="p-3">Found in emails as</th><th className="p-3">Tally party</th><th className="p-3">Activity</th><th className="p-3">Match</th><th className="p-3">Decide</th></tr>
          </thead>
          <tbody>
            {sugs.map((s) => (
              <tr key={s.id} className="border-t border-stone-100">
                <td className="p-3 font-medium"><Link className="text-red-700 hover:underline" href={`/clients/${s.cand_id}`}>{s.cand_name}</Link></td>
                <td className="p-3">{s.tally_name}{s.tally_loc && <div className="text-xs text-stone-400">{s.tally_loc}</div>}</td>
                <td className="p-3 text-xs text-stone-500">
                  <Link className="hover:underline" href={`/enquiries?client=${s.cand_id}`}>{s.cand_enq} enquiries</Link> · {s.cand_mails} emails{s.cand_last ? ` · last ${s.cand_last}` : ""}
                </td>
                <td className="p-3 text-xs">{Math.round(s.score * 100)}%</td>
                <td className="whitespace-nowrap p-3">
                  <form action={confirmSame} className="inline"><input type="hidden" name="id" value={s.id} /><input type="hidden" name="back" value={back} /><button className={btnCls}>Same → In Tally</button></form>
                  <form action={notSame} className="ml-2 inline"><input type="hidden" name="id" value={s.id} /><input type="hidden" name="back" value={back} /><button className={btnGhost}>Different → Lead</button></form>
                </td>
              </tr>
            ))}
            {sugs.length === 0 && <tr><td colSpan={5} className="p-6 text-center text-stone-400">Nothing to confirm.</td></tr>}
          </tbody>
        </table>
      </div>

      <SectionHead title={`No usable company name (${names.length})`} hint="each has real activity — say which company it is, or drop it" />
      <datalist id="company-names">{picker.map((p) => <option key={p.name} value={p.name} />)}</datalist>
      <div className="overflow-x-auto rounded-xl border border-stone-300 bg-white shadow-sm">
        <table className="w-full min-w-[900px] text-sm">
          <thead className="bg-stone-50 text-left text-xs uppercase tracking-wide text-stone-500">
            <tr><th className="p-3">Name found</th><th className="p-3">Contact</th><th className="p-3">What it has</th><th className="p-3">Decide</th></tr>
          </thead>
          <tbody>
            {names.map((n) => (
              <tr key={n.id} className="border-t border-stone-100 align-top">
                <td className="p-3 font-medium"><Link className="text-red-700 hover:underline" href={`/clients/${n.id}`}>{n.name}</Link></td>
                <td className="max-w-[16rem] truncate p-3 text-xs text-stone-600" title={n.contact ?? ""}>{n.contact ?? "—"}</td>
                <td className="p-3 text-xs text-stone-500">
                  <Link className="hover:underline" href={`/enquiries?client=${n.id}`}>{n.enq} enquiries</Link>
                  {n.quotes > 0 && ` · ${n.quotes} quotes`}{n.pos > 0 && ` · ${n.pos} POs`}{n.invs > 0 && ` · ${n.invs} invoices`} · {n.mails} emails
                </td>
                <td className="p-3">
                  <form action={assignCompany} className="flex flex-wrap gap-1.5">
                    <input type="hidden" name="id" value={n.id} /><input type="hidden" name="back" value={back} />
                    <input name="target" list="company-names" placeholder="It is really… (company name)" className={inputCls + " !w-60"} />
                    <button className={btnCls}>Merge into it</button>
                  </form>
                  <div className="mt-1.5 flex gap-1.5">
                    <form action={keepAsLead}><input type="hidden" name="id" value={n.id} /><input type="hidden" name="back" value={back} /><button className={btnGhost}>Name is fine → Lead</button></form>
                    <form action={hideNonCompany}><input type="hidden" name="id" value={n.id} /><input type="hidden" name="back" value={back} /><button className={btnGhost}>Not a company → hide</button></form>
                  </div>
                </td>
              </tr>
            ))}
            {names.length === 0 && <tr><td colSpan={4} className="p-6 text-center text-stone-400">Nothing left to fix.</td></tr>}
          </tbody>
        </table>
      </div>
    </>
  );
}
