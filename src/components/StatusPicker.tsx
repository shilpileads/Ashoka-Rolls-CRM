"use client";
import { useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { setEnquiryStatus } from "@/lib/leadActions";
import { LOST_REASONS } from "@/lib/lostReasons";

type S = "toquote" | "withmgr" | "quoted" | "po" | "lost" | "dormant";
const OPTIONS: { v: string; l: string }[] = [
  { v: "toquote", l: "Quotation due" },
  { v: "withmgr", l: "Quotation with manager (internal)" },
  { v: "quoted", l: "Quotation sent" },
  { v: "po", l: "PO received (PO / challan) / billed" },
  { v: "dormant", l: "Dormant" },
  { v: "lost", l: "Lost…" },
  { v: "delete", l: "Delete enquiry" },
  { v: "hide", l: "Hide company" },
];
const SHORT: Record<string, string> = { toquote: "Quote due", withmgr: "With manager", quoted: "Quotation sent", po: "PO received", dormant: "Dormant", lost: "Lost" };
const TONE: Record<S, string> = {
  toquote: "bg-red-50 text-red-700 border-red-200", withmgr: "bg-sky-50 text-sky-800 border-sky-200", quoted: "bg-amber-50 text-amber-800 border-amber-200",
  po: "bg-emerald-50 text-emerald-800 border-emerald-200", lost: "bg-stone-100 text-stone-700 border-stone-300", dormant: "bg-stone-100 text-stone-600 border-stone-300",
};

/** The enquiry's stage, right in the list: change it here and it is saved. Lost asks for a reason; delete asks to confirm. */
export default function StatusPicker({ id, state, days, lostReason, stage, costing }: { id: number; state: S; days: number | null; lostReason: string | null; stage?: string | null; costing?: "made" | "approved" | null }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const selRef = useRef<HTMLSelectElement>(null);
  const [asking, setAsking] = useState(false);
  const [reason, setReason] = useState("");
  const [note, setNote] = useState("");
  const [err, setErr] = useState("");

  const apply = (op: string, r?: string, n?: string) =>
    start(async () => {
      // a deleted enquiry leaves the list at once; the page reloads behind it
      const row = op === "delete" ? (selRef.current?.closest("tr") as HTMLElement | null) : null;
      if (row) row.style.display = "none";
      const res = await setEnquiryStatus(id, op, r, n);
      if (res?.error) { if (row) row.style.display = ""; setErr(res.error); return; }
      setAsking(false); setErr(""); router.refresh();
    });

  const onPick = (v: string) => {
    if (v === state) return;
    if (v === "lost") { setAsking(true); return; }
    if (v === "delete" && !window.confirm("Delete this enquiry? It is hidden everywhere and can be restored.")) return;
    if (v === "hide" && !window.confirm("Hide this company and all its enquiries? It can be restored.")) return;
    apply(v);
  };

  return (
    <div className="relative">
      <select
        ref={selRef}
        value={state}
        disabled={pending}
        onChange={(e) => onPick(e.target.value)}
        title={state === "lost" && lostReason ? lostReason : undefined}
        className={`w-[8.6rem] cursor-pointer rounded-full border px-1.5 py-0.5 text-[10px] font-semibold ${state === "toquote" && costing ? (costing === "approved" ? "border-emerald-300 bg-emerald-50 text-emerald-800" : "border-amber-300 bg-amber-50 text-amber-900") : TONE[state]} ${pending ? "opacity-50" : ""}`}
      >
        {OPTIONS.map((o) => (
          <option key={o.v} value={o.v}>
            {o.v === state ? `${(state === "po" && stage) || SHORT[o.v] || o.l.replace("…", "")}${state === "toquote" && days !== null && days > 2 ? ` · ${days}d` : ""}` : o.l}
          </option>
        ))}
        {!OPTIONS.some((o) => o.v === state) && <option value={state}>{state}</option>}
      </select>
      {asking && (
        <div className="absolute left-0 top-7 z-30 w-72 rounded-lg border border-stone-300 bg-white p-2 shadow-lg">
          <div className="mb-1 text-[11px] font-bold uppercase tracking-wide text-stone-700">Why is it lost?</div>
          <select value={reason} onChange={(e) => setReason(e.target.value)} className="mb-1 w-full rounded-md border border-stone-300 bg-white px-1.5 py-1 text-[11px]">
            <option value="">Pick a reason…</option>
            {LOST_REASONS.map((x) => <option key={x} value={x}>{x}</option>)}
          </select>
          <input value={note} onChange={(e) => setNote(e.target.value)} placeholder="Note (optional)" className="mb-1 w-full rounded-md border border-stone-300 px-1.5 py-1 text-[11px]" />
          {err && <div className="mb-1 text-[11px] font-semibold text-red-700">{err}</div>}
          <div className="flex gap-1.5">
            <button disabled={pending} onClick={() => (reason ? apply("lost", reason, note) : setErr("Pick a reason first."))}
              className="rounded-md bg-red-600 px-2 py-1 text-[11px] font-semibold text-white hover:bg-red-700">Mark lost</button>
            <button onClick={() => { setAsking(false); setErr(""); }} className="rounded-md border border-stone-300 px-2 py-1 text-[11px] font-semibold text-stone-800 hover:bg-stone-50">Cancel</button>
          </div>
        </div>
      )}
    </div>
  );
}
