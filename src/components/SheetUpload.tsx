"use client";
import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import type { SheetResult } from "@/lib/jobworkSheets";

const n = (x: number) => x.toLocaleString("en-IN");

/** Choose the Ghaziabad and/or Ahmedabad Excel sheet: it loads straight into the Jobwork dashboard. Only a sheet that looks wrong (empty, or far smaller than what the app holds) stops and asks. */
export default function SheetUpload() {
  const router = useRouter();
  const ref = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const [res, setRes] = useState<SheetResult[] | null>(null);
  const [held, setHeld] = useState<File[]>([]);

  const upload = async (files: File[], force: boolean) => {
    if (!files.length) return;
    setBusy(true); setErr(""); setRes(null);
    const f = new FormData(); files.forEach((x) => f.append("files", x)); f.set("mode", "apply"); if (force) f.set("force", "1");
    try {
      const r = await fetch("/api/jobwork/sheet", { method: "POST", body: f }); const j = await r.json();
      if (!r.ok) setErr(j.error ?? "That did not work."); else {
        const list: SheetResult[] = j.results; setRes(list);
        setHeld(list.some((x) => x.summary?.needsConfirm && !x.applied) ? files : []);
        if (list.some((x) => x.applied)) router.refresh();
      }
    } catch { setErr("The connection dropped. Try again."); }
    setBusy(false);
    if (ref.current) ref.current.value = "";
  };

  const confirm = res?.filter((x) => x.summary?.needsConfirm && !x.applied) ?? [];

  return (
    <div className="space-y-4">
      <section className="rounded-xl border-2 border-red-200 bg-red-50/50 p-4">
        <h2 className="text-[15px] font-bold text-stone-900">Upload today&apos;s sheet(s)</h2>
        <p className="mt-0.5 text-[13px] text-stone-600">Choose the Ghaziabad sheet, the Ahmedabad sheet, or both together. The dashboard updates as soon as you choose.</p>
        <div className="mt-3 flex flex-wrap items-center gap-3">
          <input ref={ref} type="file" multiple accept=".xlsx,.xlsm" disabled={busy} className="text-[13px]" onChange={(e) => { const l = e.target.files ? [...e.target.files] : []; setHeld([]); upload(l, false); }} />
          {busy ? <span className="text-[13px] font-semibold text-stone-700">Updating… (about 20 seconds)</span> : null}
        </div>
        {err ? <p className="mt-2 text-[13px] font-medium text-red-700">{err}</p> : null}
      </section>

      {res?.map((r) => (
        <section key={r.name} className={`rounded-xl border p-4 text-[13.5px] ${r.applied ? "border-emerald-300 bg-emerald-50" : "border-red-300 bg-red-50"}`}>
          {r.applied && r.summary ? (
            <p className="text-stone-900"><b className="text-emerald-800">✓ {r.unit} sheet loaded.</b> Rollers in <b>{n(r.summary.fileIn)}</b> · out <b>{n(r.summary.fileOut)}</b> · still inside <b>{n(r.summary.filePending)}</b></p>
          ) : (
            <p className="text-red-800"><b>{r.unit ? `${r.unit} sheet` : r.name}:</b> {r.summary?.needsConfirm ?? r.error}</p>
          )}
        </section>
      ))}

      {confirm.length > 0 && held.length > 0 ? (
        <button type="button" disabled={busy} onClick={() => upload(held, true)} className="rounded-md bg-red-700 px-5 py-2.5 text-[14px] font-bold text-white disabled:opacity-40">Yes, it is the complete sheet — load it</button>
      ) : null}
      {res?.some((x) => x.applied) ? <a href="/jobwork" className="inline-block rounded-md bg-emerald-700 px-5 py-2.5 text-[14px] font-bold text-white">Open the Jobwork dashboard →</a> : null}
    </div>
  );
}
