import Link from "@/components/NoPrefetchLink";
import { notFound } from "next/navigation";
import { one, query } from "@/lib/db";
import { fmtDate } from "@/components/ui";
import { inrPlain } from "@/lib/costing";
import { docHref } from "@/lib/files";
import { piDiff } from "@/lib/piVersions";

export const dynamic = "force-dynamic";

interface P { id: number; enquiry_id: number; pi_no: string | null; pi_date: string | null; amount: number | null; pdf_url: string | null; revision: number; revision_note: string | null; sent_via: string | null }
const SEL = "SELECT id, enquiry_id, pi_no, pi_date::text, amount::float8, pdf_url, revision, revision_note, sent_via FROM proforma_invoices";

/** What changed between this version of a pro-forma invoice and the one before it. */
export default async function PiChanges({ params }: { params: Promise<{ id: string }> }) {
  const id = parseInt((await params).id, 10);
  const cur = await one<P>(`${SEL} WHERE id=$1`, [id]);
  if (!cur) notFound();
  const prev = await one<P>(`${SEL} WHERE enquiry_id=$1 AND pi_no IS NOT DISTINCT FROM $2 AND id<>$3 AND (revision<$4 OR (revision=$4 AND id<$3)) ORDER BY revision DESC, id DESC LIMIT 1`, [cur.enquiry_id, cur.pi_no, cur.id, cur.revision]);
  const all = await query<P>(`${SEL} WHERE enquiry_id=$1 AND pi_no IS NOT DISTINCT FROM $2 ORDER BY revision, id`, [cur.enquiry_id, cur.pi_no]);
  // a note written as "what | before | now" is shown as it is; otherwise the two versions are compared
  const noted = (cur.revision_note ?? "").split("\n").map((x) => x.trim()).filter(Boolean);
  const rows = noted.some((x) => x.includes("|")) ? noted.map((x) => x.split("|").map((c) => c.trim())) : prev ? (await piDiff(prev.id, cur.id)).map((c) => [c.what, c.before, c.now]) : [];
  const reason = noted.some((x) => x.includes("|")) ? "" : noted.join(" ");
  const link = (p: P) => docHref(p.pdf_url) ?? `/api/doc/pi/${p.id}`;
  return (
    <div className="mx-auto max-w-4xl">
      <div className="mb-2 text-[12px]"><Link href={`/enquiries/${cur.enquiry_id}`} className="text-stone-600 hover:text-red-700">← Enquiry</Link></div>
      <h1 className="text-xl font-bold text-stone-900">What changed · PI {cur.pi_no} · Revision {cur.revision}</h1>
      {!prev ? <p className="mt-2 rounded-lg border border-stone-200 bg-white p-4 text-sm text-stone-700">This is the first version of this PI, so there is nothing before it to compare with.</p> : (
        <>
          <div className="mt-3 flex flex-wrap items-center gap-3 rounded-xl border border-stone-300 bg-white p-3 text-[13px]">
            <span>Total with GST</span>
            <span className="tabular-nums"><s className="text-red-700">₹{inrPlain(prev.amount ?? 0)}</s> → <b className="text-emerald-800">₹{inrPlain(cur.amount ?? 0)}</b></span>
            <span className="text-stone-500">{(cur.amount ?? 0) - (prev.amount ?? 0) >= 0 ? "+" : "−"}₹{inrPlain(Math.abs((cur.amount ?? 0) - (prev.amount ?? 0)))}</span>
            <span className="ml-auto flex gap-2">
              {link(prev) && <a className="rounded border border-stone-400 bg-white px-1.5 py-0.5 text-[11px] font-semibold hover:border-red-500" href={link(prev)!} target="_blank">Open earlier PDF</a>}
              {link(cur) && <a className="rounded border border-stone-400 bg-white px-1.5 py-0.5 text-[11px] font-semibold hover:border-red-500" href={link(cur)!} target="_blank">Open this PDF</a>}
            </span>
          </div>
          {reason ? <p className="mt-3 text-[13.5px] text-stone-900"><b>Reason:</b> {reason}</p> : null}
          {rows.length > 0 && (
            <div className="mt-3 overflow-hidden rounded-xl border border-stone-300 bg-white">
              <table className="w-full text-[13px]">
                <thead><tr className="bg-stone-50 text-left text-[11px] uppercase tracking-wide text-stone-600"><th className="px-3 py-1.5">What</th><th className="px-3 py-1.5">Before</th><th className="px-3 py-1.5">Now</th></tr></thead>
                <tbody>{rows.map((r, i) => (
                  <tr key={i} className="border-t border-stone-100">
                    <td className="px-3 py-1.5 font-medium text-stone-900">{r[0]}</td>
                    <td className="px-3 py-1.5 text-red-800 line-through decoration-red-300">{r[1] ?? ""}</td>
                    <td className="px-3 py-1.5 font-semibold text-emerald-900">{r[2] ?? ""}</td>
                  </tr>
                ))}</tbody>
              </table>
            </div>
          )}
          <p className="mt-3 text-[12px] text-stone-500">Versions of this PI: {all.map((p) => `Revision ${p.revision}${p.pi_date ? " · " + fmtDate(p.pi_date) : ""}`).join("  ·  ")}</p>
        </>
      )}
    </div>
  );
}
