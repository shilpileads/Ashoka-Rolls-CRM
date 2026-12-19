"use client";
import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import type { RateLine } from "@/lib/costDash/types";

/** "A roller that is not in the rate card": type all its fields once, save, and it is in the rate card (costing and quotation) and picked on this sheet. */
export default function NewRollerForm({ lines, canEdit, onAdded }: { lines: RateLine[]; canEdit: boolean; onAdded: (index: number) => void }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");
  const [f, setF] = useState({ section: "", roller: "", coating: "", thickness: "", hardness: "", min: "", std: "" });
  const stdRef = useRef<HTMLInputElement>(null), coatRef = useRef<HTMLInputElement>(null), rollerRef = useRef<HTMLInputElement>(null);
  // the "+ Coating not in the list?" line at the foot of the coating list opens this form with the section and roller of the picked line already in
  useEffect(() => {
    const h = (ev: Event) => {
      const d = (ev as CustomEvent<{ section?: string; roller?: string; coating?: string }>).detail ?? {};
      setF((p) => ({ ...p, section: d.section || p.section, roller: d.roller || p.roller, coating: d.coating || p.coating })); setMsg(""); setOpen(true);
      setTimeout(() => (d.coating ? stdRef : d.roller ? coatRef : rollerRef).current?.focus(), 80);
    };
    window.addEventListener("open-new-roller", h);
    return () => window.removeEventListener("open-new-roller", h);
  }, []);
  const sections = [...new Set(lines.map((l) => l.section))];
  const set = (k: keyof typeof f, v: string) => setF((p) => ({ ...p, [k]: v }));
  const save = async () => {
    setBusy(true); setMsg("");
    try {
      const r = await fetch("/api/costing/rate-line", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(f) });
      const j = (await r.json().catch(() => ({}))) as { ok?: boolean; error?: string; index?: number; existed?: boolean };
      if (!r.ok || !j.ok || j.index == null) { setMsg(j.error ?? "Could not save."); return; }
      onAdded(j.index);
      setMsg(j.existed ? "That roller and coating were already in the rate card: picked." : "Saved in the rate card and picked on this sheet.");
      setOpen(false); setF({ section: "", roller: "", coating: "", thickness: "", hardness: "", min: "", std: "" });
      router.refresh();
    } finally { setBusy(false); }
  };
  const box = "w-full rounded border border-stone-300 bg-white px-2 py-1 text-[13px] text-black";
  const lab = "block text-[12px] font-bold text-black";
  return (
    <div className="mt-2 text-[12.5px]">
      {!open ? null   /* opened from the foot of the roller and coating dropdowns (they say "Add it" there) */
      : !canEdit ? (
        <div className="rounded border border-stone-300 bg-stone-50 p-2">Only an admin can add a roller to the rate card. <button type="button" onClick={() => setOpen(false)} className="underline">Close</button></div>
      ) : (
        <div className="rounded-lg border border-stone-300 bg-stone-50 p-3">
          <div className="mb-2 font-bold text-black">Add a new roller to the rate card</div>
          <datalist id="rl-sections">{sections.map((s) => <option key={s} value={s} />)}</datalist>
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
            <label><span className={lab}>Section</span><input list="rl-sections" value={f.section} onChange={(e) => set("section", e.target.value)} placeholder="e.g. Winding / Finishing" className={box} /></label>
            <label className="sm:col-span-2"><span className={lab}>Roller name</span><input ref={rollerRef} value={f.roller} onChange={(e) => set("roller", e.target.value)} placeholder="e.g. Rewinder Knife Roll" className={box} /></label>
            <label><span className={lab}>Coating name</span><input ref={coatRef} value={f.coating} onChange={(e) => set("coating", e.target.value)} placeholder="e.g. Ash Black or Chrome" className={box} /></label>
            <label><span className={lab}>Coating thickness (mm)</span><input value={f.thickness} onChange={(e) => set("thickness", e.target.value)} placeholder="in mm, e.g. 12-15 or 25 (100 micron = 0.1)" className={box} /></label>
            <label><span className={lab}>Coating hardness</span><input value={f.hardness} onChange={(e) => set("hardness", e.target.value)} placeholder="e.g. 92-94° Shore A" className={box} /></label>
            <label><span className={lab}>Min rate (Rs per sq cm)</span><input inputMode="decimal" value={f.min} onChange={(e) => set("min", e.target.value)} className={box} /></label>
            <label><span className={lab}>Std rate (Rs per sq cm)</span><input ref={stdRef} inputMode="decimal" value={f.std} onChange={(e) => set("std", e.target.value)} className={box} /></label>
          </div>
          <div className="mt-2 flex flex-wrap items-center gap-2">
            <button type="button" onClick={save} disabled={busy} className="rounded-md bg-emerald-700 px-3 py-1.5 font-semibold text-white disabled:opacity-50">{busy ? "Saving…" : "Save in the rate card"}</button>
            <button type="button" onClick={() => setOpen(false)} className="rounded-md border border-stone-300 bg-white px-3 py-1.5 font-semibold">Cancel</button>
            <span className="text-[11.5px] text-stone-700">It goes into the rate card used by costing and quotations, and this sheet picks it. The rates are per sq cm of coated area. If you do not have a rate yet, leave both empty: the coating is saved and the rate shows as missing on the sheet until you type it.</span>
          </div>
        </div>
      )}
      {msg ? <div className="mt-1 font-semibold text-emerald-800">{msg}</div> : null}
    </div>
  );
}
