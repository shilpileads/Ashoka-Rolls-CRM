import Link from "@/components/NoPrefetchLink";
import { query } from "@/lib/db";
import { PageHead, fmtDate } from "@/components/ui";
import { saveDispatch } from "@/lib/jobworkActions";
import LinkedDocs from "@/components/LinkedDocs";
import { linkedFor } from "@/lib/linked";

export const dynamic = "force-dynamic";
const short = (d: string | null) => (d ? fmtDate(d).replace(/ 20(\d\d)$/, " ’$1") : "—");
interface R { enquiry_id: number | null; jc_id: number; challan_in_no: string | null; received: string | null; id: number; roll_name: string | null; job_work: string | null; roller_job_no: string | null; initial_dia: number | null; finish_dia: number | null; face_len: number | null; pending: number; days: number | null }
const OUT = "COALESCE((SELECT sum(l.qty_out) FROM jw_dispatch_lines l WHERE l.roller_id=ro.id),0)";

export default async function Dispatch({ searchParams }: { searchParams: Promise<{ client?: string; err?: string }> }) {
  const sp = await searchParams; const cid = parseInt(sp.client ?? "", 10);
  const co = Number.isFinite(cid) ? (await query<{ name: string }>("SELECT name FROM clients WHERE id=$1", [cid]))[0] : null;
  const rows = co ? await query<R>(
    `SELECT jc.enquiry_id, jc.id AS jc_id, jc.challan_in_no, jc.challan_in_date::text AS received, ro.id, ro.roll_name, ro.job_work, ro.roller_job_no, ro.initial_dia, ro.finish_dia, ro.face_len,
            (ro.qty_in - ${OUT})::int AS pending, (current_date - COALESCE(ro.in_date, jc.challan_in_date))::int AS days
     FROM jobcard_rollers ro JOIN jobcards jc ON jc.id=ro.jobcard_id WHERE jc.client_id=$1 AND ro.qty_in > ${OUT}
     ORDER BY jc.challan_in_date NULLS LAST, jc.id, ro.line_no`, [cid]) : [];
  const waiting = await query<{ id: number; name: string; pending: number }>(
    `SELECT c.id, c.name, sum(ro.qty_in - ${OUT})::int AS pending FROM jobcard_rollers ro JOIN jobcards jc ON jc.id=ro.jobcard_id JOIN clients c ON c.id=jc.client_id
     GROUP BY c.id, c.name HAVING sum(ro.qty_in - ${OUT})>0 ORDER BY c.name`);
  const links = await linkedFor(rows.map((r) => r.enquiry_id));
  const byCard = new Map<number, R[]>(); for (const r of rows) byCard.set(r.jc_id, [...(byCard.get(r.jc_id) ?? []), r]);
  const box = "rounded-md border border-stone-300 bg-white px-2 py-1.5 text-[13px]";
  const lab = "mb-0.5 block text-[11px] font-semibold uppercase tracking-wide text-stone-600";
  const today = new Date().toISOString().slice(0, 10);

  return (
    <>
      <div className="mb-1 text-[12px]"><Link href="/jobwork" className="text-stone-600 hover:text-red-700">← Jobwork</Link></div>
      <PageHead title="Dispatch rollers" sub="Pick the company, tick the rollers going out, and enter the outgoing challan. Each roller can go out up to what is still inside." />
      {sp.err && <div className="mb-3 rounded-lg border border-red-300 bg-red-50 px-3 py-2 text-[13px] font-medium text-red-800">{sp.err}</div>}
      <form method="get" action="/jobwork/dispatch" className="mb-4 flex flex-wrap items-center gap-2 text-[13px]">
        <label className="font-semibold text-stone-700">Company with rollers pending</label>
        <select name="client" defaultValue={co ? String(cid) : ""} className={`${box} min-w-[18rem]`}>
          <option value="">Choose…</option>
          {waiting.map((w) => <option key={w.id} value={w.id}>{w.name} — {w.pending} pending</option>)}
        </select>
        <button className="rounded-md border border-stone-300 bg-white px-3 py-1.5 font-semibold hover:border-stone-600">Show rollers</button>
      </form>

      {co && (
        <form action={saveDispatch} className="max-w-[900px] space-y-2">
          <input type="hidden" name="client_id" value={cid} />
          <div className="grid grid-cols-2 gap-2 rounded-xl border border-stone-300 bg-white px-3 py-2 md:grid-cols-4">
            <div><label className={lab}>Outgoing challan no.</label><input name="challan_out_no" className={`${box} w-full`} required /></div>
            <div><label className={lab}>Date out</label><input type="date" name="out_date" defaultValue={today} className={`${box} w-full`} /></div>
            <div><label className={lab}>Invoice no. (if known)</label><input name="invoice_no" className={`${box} w-full`} /></div>
            <div><label className={lab}>Remarks</label><input name="remarks" className={`${box} w-full`} /></div>
          </div>
          <p className="text-[12px] text-stone-600">Rollers are listed by the challan they came in on, oldest first. An invoice should cover rollers from one incoming challan only.</p>
          {[...byCard.entries()].map(([id, rs]) => (
            <div key={id} className="overflow-hidden rounded-xl border border-stone-300 bg-white">
              <div className="flex items-center gap-3 bg-stone-50 px-3 py-1 text-[13px]"><b>Challan {rs[0].challan_in_no || "—"}</b><span className="text-stone-600">came in {short(rs[0].received)}</span><span className="ml-auto text-stone-700">{rs.reduce((a, r) => a + r.pending, 0)} pending</span></div>
              {rs[0].enquiry_id ? <LinkedDocs l={links.get(rs[0].enquiry_id)} className="border-t border-stone-100 px-3 py-1.5" /> : null}
              <table className="w-full table-fixed text-[12.5px]"><colgroup><col className="w-8" /><col className="w-[170px]" /><col className="w-14" /><col /><col className="w-[110px]" /><col className="w-[84px]" /><col className="w-[118px]" /></colgroup><tbody>
                {rs.map((r) => (
                  <tr key={r.id} className="border-t border-stone-100">
                    <td className="px-2 py-1"><input type="checkbox" name={`pick_${r.id}`} className="accent-red-600" /></td>
                    <td className="truncate px-1 font-medium" title={r.roll_name ?? ""}>{r.roll_name || "—"}</td>
                    <td className="px-1 text-stone-600">{r.roller_job_no || ""}</td>
                    <td className="truncate px-1" title={r.job_work ?? ""}>{r.job_work || ""}</td>
                    <td className="whitespace-nowrap px-1">{[r.initial_dia, r.finish_dia && `→ ${r.finish_dia}`].filter(Boolean).join(" ")}{r.face_len ? ` × ${r.face_len}` : ""}</td>
                    <td className="whitespace-nowrap px-1 text-stone-600">{r.days != null ? `${r.days} d inside` : ""}</td>
                    <td className="whitespace-nowrap px-2 text-right"><span className="text-stone-500">send </span><input type="number" name={`qty_${r.id}`} min={1} max={r.pending} defaultValue={r.pending} className="w-11 rounded border border-stone-300 px-1 py-0 text-right" /><span className="text-stone-500"> of {r.pending}</span></td>
                  </tr>
                ))}
              </tbody></table>
            </div>
          ))}
          {rows.length === 0 && <div className="rounded-lg border border-dashed border-stone-300 p-6 text-center text-[13px] text-stone-600">No pending rollers for this company.</div>}
          {rows.length > 0 && <button className="rounded-md bg-red-600 px-4 py-2 text-sm font-semibold text-white hover:bg-red-700">Save dispatch</button>}
        </form>
      )}
    </>
  );
}
