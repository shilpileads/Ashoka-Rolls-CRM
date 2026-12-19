"use client";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { setMadeFrom } from "@/lib/madeFromActions";
import type { MadeFrom } from "@/lib/madeFrom";

/** On a quotation: shows whether it was made from the costing sheet or direct, and saves a change at once. */
export default function MadeFromBox({ quoteId, value }: { quoteId: number; value: string | null }) {
  const [v, setV] = useState<string | null>(value);
  const [msg, setMsg] = useState("");
  const [busy, start] = useTransition();
  const router = useRouter();
  const pick = (n: MadeFrom) => {
    setV(n); setMsg("Saving…");
    start(async () => {
      const r = await setMadeFrom(quoteId, n).catch(() => ({ ok: false }));
      setMsg(r.ok ? "Saved ✓" : "Not saved, press it again");
      if (r.ok) router.refresh();
    });
  };
  const btn = (on: boolean) => `rounded-md border px-3 py-1.5 text-[13px] font-semibold ${on ? "border-stone-900 bg-stone-900 text-white" : "border-stone-400 bg-white text-stone-900 hover:bg-stone-100"}`;
  return (
    <div className="no-print flex flex-wrap items-center gap-2 rounded-xl border border-stone-300 bg-white px-4 py-2.5 shadow-sm">
      <span className="mr-1 text-[13.5px] font-bold text-stone-950">This quotation was made:</span>
      <button type="button" disabled={busy} aria-pressed={v === "costing"} className={btn(v === "costing")} onClick={() => pick("costing")}>From costing sheet</button>
      <button type="button" disabled={busy} aria-pressed={v === "direct"} className={btn(v === "direct")} onClick={() => pick("direct")}>Direct (no costing sheet)</button>
      {v ? null : <span className="rounded bg-stone-200 px-1.5 text-[12px] font-semibold text-stone-900">Not recorded</span>}
      <span className="text-[12.5px] text-stone-700" role="status">{msg}</span>
    </div>
  );
}
