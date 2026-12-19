import Link from "@/components/NoPrefetchLink";
import { BTN, BTN_MAIN, short } from "@/components/desk/ui";
import { rupees, type QuoteSet } from "@/lib/quoteNumber";
import { dimsOf, sameValue, summaryLine, versionChanges, workType, type Dims } from "@/lib/quoteDims";
import type { QuoteRowFull } from "@/lib/quoteVersions";

const STATUS: Record<string, string> = { draft: "Draft", with_manager: "With manager", approved: "Approved, not sent", sent: "Sent", superseded: "Old version", rejected: "Rejected" };
const th = "border border-stone-300 bg-stone-100 px-3 py-1.5 text-left text-[11px] font-bold uppercase tracking-wide text-stone-700";
const td = "border border-stone-300 px-3 py-1.5 align-top";

interface Roll { d: Dims; qty: number | null; rate: number | null }
const kind = (name: string) => name.replace(/^new\s+/i, "").replace(/^(?:re-?coating|grinding|repair(?:ing)?)\s+of\s+/i, "");
/** The details compared between two versions, in the order they are read. */
const DETAILS: [string, (r: Roll) => string][] = [
  ["Roller type", (r) => kind(r.d.roller)], ["Dia × FL", (r) => r.d.size], ["Coating type", (r) => r.d.coating], ["Coating thickness", (r) => r.d.coatThk],
  ["Shell thickness", (r) => r.d.shellThk], ["Shell OD", (r) => r.d.shellDia], ["Bearing number", (r) => r.d.bearingNo],
  ["Quantity", (r) => (r.qty ? String(r.qty) : "")], ["Rate per roller", (r) => (r.rate ? rupees(r.rate) : "")],
];
const none = <span className="text-stone-400">not stated</span>;

/** One roller: what the version before said beside what this one says; the differences are highlighted. */
function Compare({ title, before, now, first }: { title: string; before?: Roll; now: Roll; first: boolean }) {
  return (
    <table className="w-full max-w-[34rem] flex-1 basis-[24rem] table-fixed border-collapse self-start text-[13px] text-stone-900">
      <thead><tr><th className={`${th} w-[34%]`}>{title}</th>{first ? <th className={th}>Quoted</th> : <><th className={th}>Before</th><th className={th}>Now</th></>}</tr></thead>
      <tbody>
        {DETAILS.map(([label, get]) => {
          const value = get(now), old = before ? get(before) : "";
          const differs = !first && !!value && (!before || !sameValue(old, value));
          return (
            <tr key={label} className={differs ? "bg-amber-100" : "bg-white"}>
              <td className={`${td} text-stone-700 ${differs ? "font-semibold text-stone-900" : ""}`}>{label}</td>
              {first ? <td className={`${td} font-semibold`}>{value || none}</td> : <>
                <td className={`${td} text-stone-600`}>{before ? old || none : <span className="text-stone-400">new roller</span>}</td>
                <td className={`${td} ${differs ? "font-bold" : ""}`}>{value || none}</td>
              </>}
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}

/** One quotation number of one company: the original as quoted, then each revision compared with the one before it. */
export default function QuoteSetCard({ set }: { set: Omit<QuoteSet, "versions"> & { versions: QuoteRowFull[] } }) {
  const top = set.versions[0];
  const rows = [...set.versions].reverse().map((v, i, all) => ({
    v, first: i === 0, latest: i === all.length - 1 && all.length > 1,
    rolls: (v.lines ?? []).map((l): Roll => ({ d: dimsOf(l.d, v.mfg), qty: l.qty, rate: l.rate })),
    summary: i === 0 ? "" : summaryLine(versionChanges(all[i - 1], v)),
  }));
  // the rollers of the latest version, one line each: kind of work, roller, dia, face length
  const now = rows[rows.length - 1].v.lines ?? [];
  const lines = now.map((l) => { const d = dimsOf(l.d); const [dia, fl] = d.size.split(" × "); return { work: workType([l], top.typ, top.jw), roller: kind(d.roller) || "Roller", dia: fl ? dia : "", fl: fl ?? "" }; });
  return (
    <section className="overflow-hidden rounded-xl border border-stone-300 bg-white shadow-sm">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-stone-300 px-4 py-3">
        <div className="text-[16px] font-semibold text-stone-900">{set.short} · <Link href={`/desk/companies/${set.client_id}`} className="hover:text-red-700 hover:underline">{set.client}</Link></div>
        <div className="flex flex-wrap gap-2">
          <Link href={`/enquiries/${top.enquiry_id}/revise`} className={BTN}>Revise</Link>
          <Link href={`/enquiries/${top.enquiry_id}`} className={BTN}>Enquiry</Link>
        </div>
      </div>
      {lines.length ? (
        <div className="bg-stone-50 px-4 py-2">
          <table className="text-[13.5px] text-stone-900"><tbody>
            {lines.map((r, k) => (
              <tr key={k}>
                <td className="whitespace-nowrap py-0.5 pr-8 font-bold">{r.work}</td>
                <td className="whitespace-nowrap py-0.5 pr-8 font-semibold">{r.roller}</td>
                <td className="whitespace-nowrap py-0.5 pr-8">{r.dia ? <>Dia <b>{r.dia}</b></> : ""}</td>
                <td className="whitespace-nowrap py-0.5">{r.fl ? <>FL <b>{r.fl}</b></> : ""}</td>
              </tr>
            ))}
          </tbody></table>
        </div>
      ) : null}
      {rows.map(({ v, first, latest, rolls, summary }, i) => (
        <div key={v.id} className="border-t-2 border-stone-300">
          <div className={`flex flex-wrap items-center gap-x-4 gap-y-1 px-4 py-2 ${latest ? "bg-emerald-50" : "bg-white"}`}>
            <span className="text-[15px] font-bold text-stone-900">{v.revision > 0 ? `Revision ${v.revision}` : "Original"}{latest ? <span className="ml-1.5 rounded bg-emerald-600 px-1.5 text-[10px] font-bold uppercase text-white">latest</span> : null}</span>
            <span className="text-[13px] text-stone-800">{short(v.quote_date)}</span>
            <span className="text-[12px] text-stone-600">{v.quote_no}</span>
            <span className="text-[13px] text-stone-800">{STATUS[v.status] ?? v.status}</span>
            <span className="ml-auto flex items-center gap-1.5">
              <Link href={`/quotes/${v.id}`} className={BTN}>Open</Link>
              {v.web ? <a href={v.web} target="_blank" rel="noreferrer" className={BTN_MAIN}>Open sent file</a> : <a href={`/quotes/${v.id}/pdf?dl=1`} download className={BTN_MAIN}>Download PDF</a>}
            </span>
            {/* the change in one line */}
            {!first ? <div className="w-full text-[13.5px] font-semibold text-stone-900">{summary}</div> : null}
            {v.why?.trim() ? <div className="w-full text-[13px] text-stone-800"><b>Note:</b> {v.why.trim()}</div> : null}
          </div>
          <div className="flex flex-wrap gap-4 px-4 pb-4">
            {rolls.map((r, k) => <Compare key={k} title={rolls.length > 1 ? `Roller ${k + 1}` : "Detail"} before={rows[i - 1]?.rolls[k]} now={r} first={first} />)}
          </div>
        </div>
      ))}
    </section>
  );
}
