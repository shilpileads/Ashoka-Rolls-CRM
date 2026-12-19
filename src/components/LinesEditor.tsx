"use client";
import { useState } from "react";

export interface LineInit { desc: string; hsn?: string; qty: number; rate: number; per: string; roller?: number }
const box = "w-full rounded-md border border-stone-300 bg-white px-2 py-1.5 text-[13px]";
const lab = "mb-0.5 block text-[11px] font-semibold uppercase tracking-wide text-stone-600";

/** The lines of a quotation-style bill: description, qty, rate, per; HSN for tax invoices. Shows the running total. */
export default function LinesEditor({ initial, showHsn, defaultPer, currency = "INR" }: { initial: LineInit[]; showHsn?: boolean; defaultPer: string; currency?: string }) {
  const [rows, setRows] = useState<{ k: number; q: string; r: string }[]>((initial.length ? initial : [{ desc: "", qty: 1, rate: 0, per: defaultPer }]).map((l, i) => ({ k: i, q: String(l.qty), r: l.rate ? String(l.rate) : "" })));
  const init = (i: number) => initial[i] ?? { desc: "", qty: 1, rate: 0, per: defaultPer };
  const total = rows.reduce((a, x) => a + (parseFloat(x.q) || 0) * (parseFloat(x.r) || 0), 0);
  const nextKey = () => Math.max(-1, ...rows.map((x) => x.k)) + 1;
  return (
    <div className="rounded-xl border border-stone-300 bg-white p-4">
      <div className="mb-2 flex items-center justify-between">
        <h2 className="text-[13px] font-bold uppercase tracking-wide text-stone-800">Lines</h2>
        <button type="button" onClick={() => setRows((r) => [...r, { k: nextKey(), q: "1", r: "" }])} className="rounded-md border border-stone-300 bg-white px-2.5 py-1 text-[12px] font-semibold hover:border-stone-600">+ Add line</button>
      </div>
      <input type="hidden" name="lines" value={Math.max(...rows.map((x) => x.k)) + 1} />
      <div className="space-y-2">
        {rows.map((x, n) => {
          const i = x.k; const d = init(i);
          return (
            <div key={i} className="rounded-lg border border-stone-200 bg-stone-50 p-2.5">
              <div className="grid grid-cols-2 gap-2 md:grid-cols-12">
                <div className="col-span-2 md:col-span-6"><label className={lab}>Particulars {n + 1}</label><textarea name={`l${i}_desc`} defaultValue={d.desc} rows={2} className={box} /></div>
                {showHsn && <div className="md:col-span-2"><label className={lab}>HSN / SAC</label><input name={`l${i}_hsn`} defaultValue={d.hsn ?? ""} className={box} /></div>}
                <div className="md:col-span-1"><label className={lab}>Qty</label><input name={`l${i}_qty`} type="number" step="any" value={x.q} onChange={(e) => setRows((r) => r.map((y) => (y.k === i ? { ...y, q: e.target.value } : y)))} className={box} /></div>
                <div className="md:col-span-2"><label className={lab}>Rate ({currency})</label><input name={`l${i}_rate`} type="number" step="any" value={x.r} onChange={(e) => setRows((r) => r.map((y) => (y.k === i ? { ...y, r: e.target.value } : y)))} className={box} /></div>
                <div className="md:col-span-1"><label className={lab}>Per</label><input name={`l${i}_per`} defaultValue={d.per || defaultPer} className={box} /></div>
                {d.roller ? <input type="hidden" name={`l${i}_roller`} value={d.roller} /> : null}
                {rows.length > 1 && <div className="flex items-end"><button type="button" onClick={() => setRows((r) => r.filter((y) => y.k !== i))} className="text-[12px] text-red-700 underline">Remove</button></div>}
              </div>
            </div>
          );
        })}
      </div>
      <div className="mt-2 text-right text-[13px] text-stone-700">Basic total: <b className="tabular-nums">{currency} {total.toLocaleString("en-IN", { maximumFractionDigits: 2 })}</b> <span className="text-stone-500">(GST is added on the document)</span></div>
    </div>
  );
}
