"use client";
// The rollers of an enquiry as one table: roller, type of work, sizes and quantity, all editable, one Save.
import { useState } from "react";
import { useFormStatus } from "react-dom";
import { WORK_KINDS } from "@/lib/rollSpec";

export interface RollRow {
  id: number | null; roll_type: string; job_kind: string; is_new: boolean;
  dia: string; fl: string; bearing_centre: string; qty: string; repair_work: string; other_spec: string;
}

const box = "w-full rounded-md border border-stone-300 bg-white px-2 py-1 text-[13.5px] text-stone-950 outline-none focus:border-stone-600";
const COLS = "grid grid-cols-[1.5rem_minmax(9rem,1.5fr)_minmax(9rem,1.2fr)_4.8rem_4.8rem_4.8rem_3.6rem_1.5rem] items-center gap-x-2";

function Save({ dirty }: { dirty: boolean }) {
  const { pending } = useFormStatus();
  return <button disabled={pending || !dirty} className="rounded-lg bg-red-600 px-4 py-1.5 text-sm font-semibold text-white hover:bg-red-700 disabled:bg-stone-300">{pending ? "Saving…" : "Save rollers"}</button>;
}

export default function RollTable({ enquiryId, rows, rollers, newEnquiry, enquiryKind, action }: {
  enquiryId: number; rows: RollRow[]; rollers: string[]; newEnquiry: boolean; enquiryKind: string; action: (f: FormData) => void | Promise<void>;
}) {
  const blank = (): RollRow => ({ id: null, roll_type: "", job_kind: "", is_new: newEnquiry, dia: "", fl: "", bearing_centre: "", qty: "1", repair_work: "", other_spec: "" });
  const [list, setList] = useState<(RollRow & { remove?: boolean })[]>(() => (rows.length ? rows : [blank()]));
  const [dirty, setDirty] = useState(false);
  const set = (i: number, k: keyof RollRow | "remove", v: string | boolean) => { setList((p) => p.map((r, j) => (j === i ? { ...r, [k]: v } : r))); setDirty(true); };
  const used = list.filter((r) => !r.remove && (r.id !== null || r.roll_type.trim() || r.dia || r.fl));
  const total = used.reduce((s, r) => s + (Number(r.qty) > 0 ? Math.round(Number(r.qty)) : 1), 0);
  const num = (i: number, k: "dia" | "fl" | "bearing_centre", label: string) => (
    <input name={`t${i}_${k}`} aria-label={label} type="number" step="any" min={0} value={list[i][k]} onChange={(e) => set(i, k, e.target.value)} className={box + " tabular-nums [appearance:textfield]"} />
  );

  return (
    <form action={action}>
      <input type="hidden" name="enquiry_id" value={enquiryId} />
      <input type="hidden" name="row_count" value={list.length} />
      <datalist id="rt-rollers">{rollers.map((n) => <option key={n} value={n} />)}</datalist>
      <div className="overflow-x-auto">
        <div className="min-w-[46rem]">
          <div className={COLS + " border-b border-stone-300 pb-1.5 text-[11px] font-bold uppercase tracking-wide text-stone-700"}>
            <span>#</span><span>Roller type</span><span>Type of work</span><span>Dia mm</span><span>Face mm</span><span title="Bearing centre distance">Brg centre</span><span>Qty</span><span />
          </div>
          {list.map((r, i) => (
            <div key={r.id ?? `new${i}`} className={`border-b border-stone-200 py-2 ${r.remove ? "bg-red-50 opacity-60" : ""}`}>
              <input type="hidden" name={`t${i}_id`} value={r.id ?? ""} />
              <input type="hidden" name={`t${i}_remove`} value={r.remove ? "1" : ""} />
              <div className={COLS}>
                <span className="text-[13px] font-semibold tabular-nums text-stone-700">{i + 1}</span>
                <input name={`t${i}_roller`} aria-label="Roller type" list="rt-rollers" autoComplete="off" value={r.roll_type} onChange={(e) => set(i, "roll_type", e.target.value)} className={box + " font-semibold"} />
                {r.is_new ? <span className="px-2 text-[13.5px] text-stone-900">New roller<input type="hidden" name={`t${i}_kind`} value={r.job_kind} /></span> : (
                  <select name={`t${i}_kind`} aria-label="Type of work" value={r.job_kind} onChange={(e) => set(i, "job_kind", e.target.value)} className={box}>
                    <option value="">{enquiryKind ? `${enquiryKind} (whole enquiry)` : "Choose"}</option>
                    {WORK_KINDS.map((k) => <option key={k} value={k}>{k}</option>)}
                    {r.job_kind && !WORK_KINDS.includes(r.job_kind) ? <option value={r.job_kind}>{r.job_kind}</option> : null}
                  </select>
                )}
                {num(i, "dia", "Diameter in mm")}{num(i, "fl", "Face length in mm")}{num(i, "bearing_centre", "Bearing centre in mm")}
                <input name={`t${i}_qty`} aria-label="Quantity" type="number" min={1} step={1} value={r.qty} onChange={(e) => set(i, "qty", e.target.value)} className={box + " font-semibold tabular-nums [appearance:textfield]"} />
                <button type="button" title={r.remove ? "Keep this roller" : "Remove this roller"} onClick={() => { if (r.id === null) { setList((p) => p.filter((_, j) => j !== i)); setDirty(true); } else set(i, "remove", !r.remove); }}
                  className="text-[15px] text-stone-600 hover:text-red-700">{r.remove ? "↺" : "✕"}</button>
              </div>
              <div className="mt-1.5 grid grid-cols-2 gap-x-2 pl-8 pr-8">
                <textarea name={`t${i}_work`} aria-label="Work needed" placeholder="Work needed" rows={2} value={r.repair_work} onChange={(e) => set(i, "repair_work", e.target.value)} className={box + " resize-y !text-[12.5px] leading-snug"} />
                <textarea name={`t${i}_spec`} aria-label="Damage and other details" placeholder="Damage / other details" rows={2} value={r.other_spec} onChange={(e) => set(i, "other_spec", e.target.value)} className={box + " resize-y !text-[12.5px] leading-snug"} />
              </div>
            </div>
          ))}
        </div>
      </div>
      <div className="mt-3 flex flex-wrap items-center gap-3">
        <span className="text-[15px] font-bold text-stone-950">Total: {total} roller{total === 1 ? "" : "s"}</span>
        <button type="button" onClick={() => { setList((p) => [...p, blank()]); setDirty(true); }} className="rounded-lg border border-stone-300 bg-white px-3 py-1.5 text-sm font-medium text-stone-900 hover:border-stone-600">+ Add a roller</button>
        <span className="ml-auto text-[12.5px] font-semibold text-amber-800">{dirty ? "Not saved yet" : ""}</span>
        <Save dirty={dirty} />
      </div>
    </form>
  );
}
