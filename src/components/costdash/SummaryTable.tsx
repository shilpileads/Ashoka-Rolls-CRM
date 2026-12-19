"use client";
import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";

export interface SumLine { rid: number; no: number; roller: string; dia: number | null; fl: number | null; qty: number; kind: "new_roll" | "job_work"; status: "none" | "draft" | "approved"; total: number | null; by: string | null }
const rs = (n: number) => "Rs " + Math.round(n).toLocaleString("en-IN");

export default function SummaryTable({ enquiryId, lines, canApprove }: { enquiryId: number; lines: SumLine[]; canApprove: boolean }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");
  const post = (body: Record<string, unknown>) => fetch("/api/costing", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ enquiry_id: enquiryId, ...body }) }).then(async (r) => ({ ok: r.ok, j: (await r.json().catch(() => ({}))) as { error?: string } }));

  const setKind = async (l: SumLine, k: string) => {
    if (l.status !== "none" && !window.confirm(`Change line ${l.no} to a different type of work? Its saved costing will start again for the new type.`)) return;
    setBusy(true); await post({ action: "set_kind", roll_id: l.rid, work_kind: k }); setBusy(false); router.refresh();
  };
  const costAll = async () => {
    setBusy(true); setMsg("Reading the enquiry and drawings and costing every line…");
    const r = await fetch("/api/costing", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ enquiry_id: enquiryId, action: "cost_all" }) });
    const j = (await r.json().catch(() => ({}))) as { error?: string; made?: number; kept?: number; still_na?: number };
    setBusy(false);
    setMsg(r.ok ? `Costed ${j.made} line${j.made === 1 ? "" : "s"}${j.kept ? `, ${j.kept} already had a costing (left as it was)` : ""}${j.still_na ? `. ${j.still_na} still have a red NA: open them to fill the gaps.` : "."}` : (j.error ?? "Could not cost the lines"));
    router.refresh();
  };
  const copyFrom = async (l: SumLine, from: string) => {
    if (!from) return;
    if (l.status !== "none" && !window.confirm(`Replace line ${l.no}'s costing with a copy of line ${lines.find((x) => x.rid === +from)?.no}? Its size, quantity and drawing stay.`)) return;
    setBusy(true); const r = await post({ action: "copy", roll_id: l.rid, from_roll_id: +from }); setBusy(false);
    setMsg(r.ok ? `Line ${l.no} copied from line ${lines.find((x) => x.rid === +from)?.no}.` : `Line ${l.no}: ${r.j.error ?? "could not copy"}`); router.refresh();
  };
  const approvable = lines.filter((l) => l.status === "draft" && l.total != null);
  const approveAll = async () => {
    if (!window.confirm(`Mark ${approvable.length} costing${approvable.length > 1 ? "s" : ""} as approved?`)) return;
    setBusy(true); setMsg("");
    for (const l of approvable) { const r = await post({ action: "approve", roll_id: l.rid }); if (!r.ok) { setMsg(`Line ${l.no}: ${r.j.error ?? "could not approve"}`); break; } }
    setBusy(false); router.refresh();
  };

  const costed = lines.filter((l) => l.total != null);
  const grand = costed.reduce((a, l) => a + (l.total as number) * l.qty, 0);
  const missing = lines.length - costed.length;
  const th = "px-2 py-1.5 text-left text-[11px] font-semibold uppercase tracking-wide text-stone-600";
  return (
    <div className="rounded-lg border border-stone-300 bg-white p-3">
      <table className="w-full text-[13px]">
        <thead><tr className="border-b border-stone-300"><th className={th}>Line</th><th className={th}>Roller</th><th className={th}>Size (mm)</th><th className={th}>Qty</th><th className={th}>Type of work</th>
          <th className={th}>Copy from</th><th className={`${th} text-right`}>Cost of one</th><th className={`${th} text-right`}>Line total</th><th className={th}>State</th><th className={th}></th></tr></thead>
        <tbody>
          {lines.map((l) => (
            <tr key={l.rid} className="border-b border-stone-100">
              <td className="px-2 py-1.5 font-semibold">{l.no}</td>
              <td className="px-2 py-1.5">{l.roller || "—"}</td>
              <td className="px-2 py-1.5">{l.dia && l.fl ? `${l.dia} x ${l.fl}` : "—"}</td>
              <td className="px-2 py-1.5">{l.qty}</td>
              <td className="px-2 py-1.5">
                <select disabled={busy} value={l.kind} onChange={(e) => setKind(l, e.target.value)} className="rounded-md border border-stone-300 bg-white px-1.5 py-0.5 text-[12px]">
                  <option value="new_roll">New roller</option><option value="job_work">Job work</option>
                </select>
              </td>
              <td className="px-2 py-1.5">
                {l.status === "approved" ? null : (
                  <select disabled={busy} value="" onChange={(e) => copyFrom(l, e.target.value)} className="rounded-md border border-stone-300 bg-white px-1 py-0.5 text-[12px]" title="Copy the costing of a twin line; this line keeps its own size, quantity and drawing">
                    <option value="">line…</option>
                    {lines.filter((x) => x.rid !== l.rid && x.status !== "none").map((x) => <option key={x.rid} value={x.rid}>Line {x.no}</option>)}
                  </select>)}
              </td>
              <td className="px-2 py-1.5 text-right tabular-nums">{l.total != null ? rs(l.total) : l.status === "none" ? "—" : "NA"}</td>
              <td className="px-2 py-1.5 text-right font-semibold tabular-nums">{l.total != null ? rs(l.total * l.qty) : "—"}</td>
              <td className="px-2 py-1.5">
                {l.status === "approved" ? <span className="rounded-full border border-emerald-300 bg-emerald-50 px-2 py-0.5 text-[11px] font-semibold text-emerald-800">Approved{l.by ? ` by ${l.by}` : ""}</span>
                  : l.status === "draft" ? <span className="rounded-full border border-amber-300 bg-amber-50 px-2 py-0.5 text-[11px] font-semibold text-amber-900">{l.total != null ? "Costed" : "Total NA"}</span>
                  : <span className="rounded-full border border-stone-300 bg-stone-50 px-2 py-0.5 text-[11px] font-semibold text-stone-700">Not costed</span>}
              </td>
              <td className="px-2 py-1.5 text-right"><Link href={`/enquiries/${enquiryId}/costing?roll=${l.rid}`} className="rounded-md border border-black px-2.5 py-1 text-[12px] font-semibold hover:bg-stone-100">{l.status === "none" ? "Cost this line" : "Open costing"}</Link></td>
            </tr>
          ))}
        </tbody>
        <tfoot>
          <tr><td colSpan={7} className="px-2 py-2 text-right text-[13px] font-bold">Grand total{missing ? ` (${costed.length} of ${lines.length} lines)` : ""}</td>
            <td className="px-2 py-2 text-right text-[16px] font-bold tabular-nums">{costed.length ? rs(grand) : "—"}</td><td colSpan={2} /></tr>
        </tfoot>
      </table>
      {missing ? <div className="mt-1 text-[12px] text-stone-600">{missing} line{missing > 1 ? "s are" : " is"} not costed yet, so the grand total is not complete. Each line total is the cost of one roller x its quantity.</div> : null}
      {msg ? <div className="mt-1 text-[12px] font-semibold text-stone-800">{msg}</div> : null}
      <div className="mt-3 flex flex-wrap items-center gap-2">
        <button disabled={busy} onClick={costAll} className="rounded-md border border-black bg-white px-3 py-1.5 text-[13px] font-semibold hover:bg-stone-100 disabled:opacity-40" title="Costs every line that has no costing yet, from the enquiry and drawings. Lines already costed are not touched.">Cost all lines{lines.some((l) => l.status === "none") ? ` (${lines.filter((l) => l.status === "none").length} not costed)` : ""}</button>
        {canApprove ? <button disabled={busy || !approvable.length} onClick={approveAll} className="rounded-md border border-emerald-800 bg-emerald-700 px-3 py-1.5 text-[13px] font-semibold text-white disabled:opacity-40" title={approvable.length ? "" : "Nothing waiting for approval"}>Approve all costed lines{approvable.length ? ` (${approvable.length})` : ""}</button> : null}
        <span className="flex-1" />
        <Link href={`/enquiries/${enquiryId}/quote`} className="rounded-md border border-black bg-black px-3 py-1.5 text-[13px] font-semibold text-white">Make quotation for all lines</Link>
      </div>
    </div>
  );
}
