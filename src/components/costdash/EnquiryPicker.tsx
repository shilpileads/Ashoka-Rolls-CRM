"use client";
import Link from "next/link";
import QuoteByChat from "./QuoteByChat";

export interface PickOpt { id: number; roll: number | null; label: string }

/** The strip on top of the costing dashboard: switch between New roller and Job work, and pick which enquiry (roller line) is being costed. */
export default function EnquiryPicker({ type, options, current }: { type: "new_roll" | "job_work"; options: PickOpt[]; current: string }) {
  const pill = (on: boolean) => `rounded-md border px-3 py-1 text-[12.5px] font-semibold ${on ? "border-red-600 bg-red-600 text-white" : "border-stone-300 bg-white text-stone-800 hover:bg-stone-50"}`;
  return (
    <div className="mb-2 flex flex-wrap items-center gap-2 rounded-lg border border-stone-300 bg-white px-3 py-2 text-[13px] text-black">
      <b className="mr-1">Costing dashboard</b>
      <Link href="/costing/pick?type=new_roll" className={pill(type === "new_roll")}>New roller</Link>
      <Link href="/costing/pick?type=job_work" className={pill(type === "job_work")}>Job work</Link>
      <label className="ml-2 flex min-w-[260px] flex-1 items-center gap-2">
        <span className="font-semibold">Enquiry</span>
        <select value={current} className="min-w-0 flex-1 rounded-lg border border-stone-300 bg-white px-2.5 py-1.5 text-[13px] text-black"
          onChange={(e) => { const [id, roll] = e.target.value.split(":"); window.location.href = `/enquiries/${id}/costing${roll ? `?roll=${roll}` : ""}`; }}>
          {options.map((o) => <option key={`${o.id}:${o.roll ?? ""}`} value={`${o.id}:${o.roll ?? ""}`}>{o.label}</option>)}
        </select>
      </label>
      <Link href={`/costing/pick?type=${type}&list=1`} className="font-semibold text-red-700 underline">All enquiries (list)</Link>
      <Link href="/quotedesk" className="font-semibold text-red-700 underline">+ New enquiry</Link>
      <QuoteByChat enquiryId={Number(current.split(":")[0])} className="rounded-md border border-red-600 bg-white px-3 py-1 text-[12.5px] font-semibold text-red-700 hover:bg-red-50" />
    </div>
  );
}
