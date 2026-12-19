"use client";
import { useState } from "react";
import { JOB_OPTIONS } from "@/lib/costDash/types";

// the suggested kinds of job work (the costing dashboard's seven); anything else can be typed
const WORKS = JOB_OPTIONS.map((o) => o[0]);
const box = "h-9 w-full rounded-md border border-stone-300 bg-white px-2.5 text-[13px] text-stone-900 placeholder:text-stone-400 focus:border-stone-700 focus:outline-none";
const lab = "mb-1 block text-[12px] font-semibold text-stone-700";
const th = "px-1.5 pb-1.5 text-left text-[11px] font-semibold uppercase tracking-wide text-stone-600";

function Section({ n, title, hint, children }: { n: number; title: string; hint?: string; children: React.ReactNode }) {
  return (
    <section className="overflow-hidden rounded-xl border border-stone-300 bg-white">
      <div className="flex items-baseline gap-3 border-b border-stone-200 bg-stone-50 px-4 py-2.5">
        <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-stone-900 text-[12px] font-bold text-white">{n}</span>
        <h2 className="text-[15px] font-bold text-stone-900">{title}</h2>
        {hint ? <span className="text-[12px] text-stone-600">{hint}</span> : null}
      </div>
      <div className="p-4">{children}</div>
    </section>
  );
}

export default function JobcardForm({ parties, rollNames, rubbers, action, today, err, enquiryId, party0 }: {
  parties: { v: string; code: string | null }[]; rollNames: string[]; rubbers: string[]; action: (f: FormData) => void; today: string; err?: string; enquiryId?: string; party0?: string;
}) {
  const [lines, setLines] = useState([0]);
  const [party, setParty] = useState(party0 ?? "");
  const [code, setCode] = useState(() => parties.find((p) => p.v.toLowerCase() === (party0 ?? "").trim().toLowerCase())?.code ?? "");
  const [fileName, setFileName] = useState("");
  const add = (k: number) => setLines((l) => { let last = l[l.length - 1] ?? -1; const out = [...l]; for (let x = 0; x < k; x++) out.push(++last); return out; });
  // the company and its party code fill each other in: type either one
  const onParty = (v: string) => { setParty(v); const p = parties.find((x) => x.v.toLowerCase() === v.trim().toLowerCase()); if (p?.code) setCode(p.code); };
  const onCode = (v: string) => { setCode(v); const t = v.trim().toLowerCase(); if (!t) return; const p = parties.find((x) => (x.code ?? "").trim().toLowerCase() === t); if (p) setParty(p.v); };
  return (
    <form action={action} className="max-w-[1500px] space-y-4">
      {enquiryId && <input type="hidden" name="enquiry_id" value={enquiryId} />}
      {enquiryId && <div className="rounded-lg border border-sky-300 bg-sky-50 px-3 py-2 text-[13px] text-sky-900">This challan will be recorded as the order for the enquiry you came from. A jobwork order often has no PO, the challan is the order.</div>}
      {err && <div className="rounded-lg border border-red-300 bg-red-50 px-3 py-2 text-[13px] font-medium text-red-800">{err}</div>}

      <Section n={1} title="Challan details" hint="what is written on the challan the rollers came on">
        <datalist id="parties">{parties.map((p) => <option key={p.v} value={p.v} label={p.code ?? undefined} />)}</datalist>
        <datalist id="partycodes">{parties.filter((p) => p.code).map((p) => <option key={p.v} value={p.code as string} label={p.v} />)}</datalist>
        <div className="grid max-w-[860px] grid-cols-1 gap-x-5 gap-y-3.5 md:grid-cols-2">
          <div><label className={lab}>Company <span className="text-red-600">*</span></label>
            <input name="party" list="parties" value={party} onChange={(e) => onParty(e.target.value)} placeholder="Type a name…" className={box} autoComplete="off" required /></div>
          <div><label className={lab}>Party code</label>
            <input name="party_code" list="partycodes" value={code} onChange={(e) => onCode(e.target.value)} placeholder="e.g. 082" className={box} autoComplete="off" /></div>

          <div><label className={lab}>Unit <span className="text-red-600">*</span></label>
            <select name="unit" className={box} defaultValue="Ghaziabad"><option value="Ghaziabad">Ghaziabad</option><option value="Ahmedabad">Ahmedabad</option></select></div>
          <div><label className={lab}>Challan no. <span className="text-red-600">*</span></label><input name="challan_in_no" className={box} required /></div>

          <div><label className={lab}>Challan date</label><input type="date" name="challan_in_date" defaultValue={today} className={box} /></div>
          <div><label className={lab}>Date received</label><input type="date" name="received_on" defaultValue={today} className={box} /></div>

          <div><label className={lab}>Job card no.</label><input name="job_no" placeholder="blank = next number" className={box} /></div>
          <div><label className={lab}>Client PO / work order no.</label><input name="po_ref" placeholder="blank if none" className={box} /></div>

          <div className="md:col-span-2">
            <label className={lab}>Challan copy</label>
            <label className="flex h-9 cursor-pointer items-center gap-2 rounded-md border border-dashed border-stone-400 bg-stone-50 px-3 text-[13px] text-stone-800 hover:border-stone-700 hover:bg-white">
              <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M21.44 11.05l-9.19 9.19a6 6 0 0 1-8.49-8.49l9.19-9.19a4 4 0 0 1 5.66 5.66l-9.2 9.19a2 2 0 0 1-2.83-2.83l8.49-8.48" /></svg>
              <span className="font-semibold">{fileName ? "Change file" : "Attach challan copy (photo or PDF)"}</span>
              {fileName ? <span className="truncate text-stone-600">{fileName}</span> : null}
              <input type="file" name="challan_file" accept="image/*,.pdf" className="sr-only" onChange={(e) => setFileName(e.target.files?.[0]?.name ?? "")} />
            </label>
          </div>
          <div className="md:col-span-2"><label className={lab}>Other remarks</label><input name="remarks" className={box} /></div>
        </div>
      </Section>

      <Section n={2} title="Rollers on this challan" hint="pick a name from the list or type your own; they show as pending straight away">
        <input type="hidden" name="lines" value={Math.max(...lines) + 1} />
        <datalist id="rollnames">{rollNames.map((r) => <option key={r} value={r} />)}</datalist>
        <datalist id="works">{WORKS.map((w) => <option key={w} value={w} />)}</datalist>
        <datalist id="rubbers">{rubbers.map((r) => <option key={r} value={r} />)}</datalist>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[1340px] table-fixed border-separate border-spacing-y-0">
            <colgroup>
              <col className="w-9" /><col className="w-[190px]" /><col className="w-[170px]" /><col className="w-[96px]" /><col className="w-[60px]" />
              <col className="w-[84px]" /><col className="w-[84px]" /><col className="w-[84px]" /><col className="w-[84px]" /><col className="w-[84px]" /><col className="w-[84px]" />
              <col className="w-[110px]" /><col className="w-[92px]" /><col /><col className="w-[64px]" />
            </colgroup>
            <thead>
              <tr>
                <th className={th}>#</th><th className={th}>Roller</th><th className={th}>Job work</th><th className={th}>Roller job no.</th><th className={th}>Qty</th>
                <th className={th}>Initial dia</th><th className={th}>Finish dia</th><th className={th}>Face length</th><th className={th}>Camber</th><th className={th}>Hardness</th><th className={th}>Thickness</th>
                <th className={th}>Rubber type</th><th className={th}>Journal repair</th><th className={th}>Remark</th><th className={th}></th>
              </tr>
            </thead>
            <tbody>
              {lines.map((i, n) => (
                <tr key={i} className={n % 2 ? "bg-stone-50" : ""}>
                  <td className="px-1.5 py-1 text-[13px] font-semibold text-stone-500">{n + 1}</td>
                  <td className="px-1 py-1"><input name={`l${i}_name`} list="rollnames" placeholder="Pick or type" className={box} aria-label={`Roller ${n + 1}`} autoComplete="off" /></td>
                  <td className="px-1 py-1"><input name={`l${i}_work`} list="works" placeholder="Pick or type" className={box} aria-label="Job work" autoComplete="off" /></td>
                  <td className="px-1 py-1"><input name={`l${i}_job`} className={box} aria-label="Roller job no." /></td>
                  <td className="px-1 py-1"><input name={`l${i}_qty`} type="number" min={1} defaultValue={1} className={`${box} text-right`} aria-label="Qty" /></td>
                  <td className="px-1 py-1"><input name={`l${i}_ini`} className={`${box} text-right`} aria-label="Initial dia" /></td>
                  <td className="px-1 py-1"><input name={`l${i}_fin`} className={`${box} text-right`} aria-label="Finish dia" /></td>
                  <td className="px-1 py-1"><input name={`l${i}_fl`} className={`${box} text-right`} aria-label="Face length" /></td>
                  <td className="px-1 py-1"><input name={`l${i}_camber`} className={box} aria-label="Camber" /></td>
                  <td className="px-1 py-1"><input name={`l${i}_hard`} className={box} aria-label="Hardness" /></td>
                  <td className="px-1 py-1"><input name={`l${i}_thk`} className={box} aria-label="Thickness" /></td>
                  <td className="px-1 py-1"><input name={`l${i}_rubber`} list="rubbers" className={box} aria-label="Rubber type" autoComplete="off" /></td>
                  <td className="px-1 py-1"><input name={`l${i}_jr`} placeholder="yes / no" className={box} aria-label="Journal / thread repair" /></td>
                  <td className="px-1 py-1"><input name={`l${i}_remark`} className={box} aria-label="Remark" /></td>
                  <td className="px-1 py-1 text-center">{lines.length > 1 ? <button type="button" onClick={() => setLines((l) => l.filter((x) => x !== i))} className="text-[12px] text-red-700 underline">Remove</button> : null}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <div className="mt-3 flex flex-wrap items-center gap-2">
          <button type="button" onClick={() => add(1)} className="rounded-md border border-stone-400 bg-white px-3 py-1.5 text-[13px] font-semibold hover:border-stone-800">+ Add roller</button>
          <button type="button" onClick={() => add(5)} className="rounded-md border border-stone-300 bg-white px-3 py-1.5 text-[13px] hover:border-stone-700">+ Add 5 rollers</button>
          <span className="text-[12px] text-stone-600">{lines.length} roller{lines.length === 1 ? "" : "s"} on this challan</span>
        </div>
      </Section>

      <div className="flex items-center gap-3">
        <button className="rounded-md bg-red-600 px-5 py-2.5 text-sm font-semibold text-white hover:bg-red-700">Save and add to pending</button>
        <span className="text-[12px] text-stone-600">Fields marked <span className="text-red-600">*</span> are needed; everything else can be left blank.</span>
      </div>
    </form>
  );
}
