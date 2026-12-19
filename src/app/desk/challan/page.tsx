import Link from "@/components/NoPrefetchLink";
import { parseDF } from "@/lib/desk";
import { deskChallans } from "@/lib/deskMore";
import DeskFilters from "@/components/desk/DeskFilters";
import { FolderHead, moreHref } from "@/components/desk/folder";
import { docHref } from "@/lib/files";
import { Btn, Empty, More, short } from "@/components/desk/ui";

export const dynamic = "force-dynamic";
const noPrefix = (n: string) => n.replace(/^ARLLP\/[^/]+\/\d{4}-\d{2}\//, "");

const TH = "px-3 py-2.5 text-left text-[10.5px] font-extrabold uppercase leading-tight tracking-wide text-stone-950";
const TD = "px-3 py-3 align-top text-[13.5px] text-stone-900";
const ACT = "rounded-lg border border-stone-300 bg-white px-3 py-1.5 text-[13px] font-semibold text-stone-800 hover:border-red-400 hover:text-red-700";

/** The challans the rollers came in on, newest first, with the enquiry and PI each one belongs to. */
export default async function ChallanFolder({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const sp = await searchParams; const f = parseDF(sp);
  const all = await deskChallans(f); const rows = all.slice(0, f.n);
  const showCompany = f.company == null;
  const add = `/desk/challan/new${f.company != null ? `?company=${f.company}` : ""}`;
  return (
    <>
      <FolderHead f={f} folder="Challans received" sub="The challans clients sent rollers on, newest first." actions={<><Btn main href={add}>Upload a challan</Btn><Btn href="/jobwork">Jobwork: pending rollers</Btn></>} />
      <DeskFilters placeholder="Search challans: company, challan number, roller, job number..." noWork />
      {rows.length === 0 ? <Empty>No challans match.</Empty> : (
        <div className="overflow-x-auto rounded-xl border border-stone-300 bg-white shadow-[0_1px_2px_rgba(28,25,23,0.06)]">
          <table className="w-full min-w-[60rem] border-collapse">
            <thead>
              <tr className="border-b border-red-200 bg-red-50">
                <th className={TH}>Challan date</th>
                <th className={TH}>Challan number</th>
                {showCompany ? <th className={TH}>Company</th> : null}
                <th className={TH}>Rollers</th>
                <th className={TH}>Type of work</th>
                <th className={`${TH} text-right`}>In / pending</th>
                <th className={TH}>Enquiry</th>
                <th className={TH}>PI</th>
                <th className={TH} />
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => {
                const file = docHref(r.file_url);
                let extra: { label: string; value: string }[] = []; try { extra = JSON.parse(r.extra_json ?? "[]"); } catch { /* nothing to show */ }
                const details = [r.vehicle_no && `Vehicle ${r.vehicle_no}`, r.transporter, r.eway_no && `E-way ${r.eway_no}`, r.return_by && `Return by ${short(r.return_by)}`, r.declared_value ? `Value ₹${Math.round(r.declared_value).toLocaleString("en-IN")}` : "", ...extra.map((x) => `${x.label}: ${x.value}`)].filter(Boolean).join(" · ");
                return (
                  <tr key={r.id} className="border-t border-stone-200 hover:bg-stone-50">
                    <td className={`${TD} whitespace-nowrap`}>{short(r.d) || <span className="text-stone-400">—</span>}</td>
                    <td className={`${TD} font-semibold`}>{r.challan_no ? <span className="break-all">{r.challan_no}</span> : <span className="font-normal text-stone-400">no number</span>}{r.job_no ? <div className="text-[12px] font-normal text-stone-600">Job card {r.job_no}</div> : null}{details ? <div className="max-w-[16rem] text-[12px] font-normal text-stone-600">{details}</div> : null}</td>
                    {showCompany ? <td className={TD}>{r.client_id ? <Link href={`/desk/companies/${r.client_id}`} className="font-semibold hover:text-red-700">{r.company}</Link> : r.company}</td> : null}
                    <td className={TD}>{r.rollers ?? <span className="text-stone-400">—</span>}</td>
                    <td className={TD}>{r.work ?? <span className="text-stone-400">—</span>}</td>
                    <td className={`${TD} whitespace-nowrap text-right tabular-nums`}>{r.qty_in} / <b className={r.pending > 0 ? "text-red-700" : "text-emerald-700"}>{r.pending > 0 ? r.pending : "done"}</b></td>
                    <td className={TD}>{r.enquiry_id ? <Link href={`/enquiries/${r.enquiry_id}`} className="font-semibold text-red-700 underline-offset-2 hover:underline">{r.enq_rollers ?? "Enquiry"}</Link> : <span className="text-stone-400">not linked</span>}{r.quote_id ? <div className="text-[12px]"><Link href={`/quotes/${r.quote_id}`} className="text-stone-700 hover:text-red-700 hover:underline">Quotation {noPrefix(r.quote_no ?? "")}</Link></div> : null}</td>
                    <td className={TD}>{r.pi_id ? <Link href={`/pi/${r.pi_id}`} className="font-semibold text-red-700 underline-offset-2 hover:underline">{noPrefix(r.pi_no ?? "PI")}</Link> : <span className="text-stone-400">—</span>}</td>
                    <td className={`${TD} whitespace-nowrap text-right`}>
                      <span className="inline-flex items-center gap-1.5">
                        {file ? <><a href={file} target="_blank" className={ACT}>Open challan</a><a href={file.startsWith("/api/file") ? `${file}&dl=1` : file} className={ACT}>Download</a></> : null}
                        {r.client_id ? <Link href={`/jobwork/${r.client_id}?show=all&open=${r.id}`} className={ACT}>Job card</Link> : null}
                        {r.pi_id ? <Link href={`/pi/${r.pi_id}?draft=1#mail`} className={ACT}>Draft PI mail</Link> : null}
                      </span>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
      <More shown={all.length} limit={f.n} href={moreHref("/desk/challan", sp, f.n + 50)} />
    </>
  );
}
